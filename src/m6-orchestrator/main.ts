import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  loadRegistry,
  overrideAllRoutes,
  routeForTaskKind,
  type AgentRegistry,
  type TaskRoute,
} from "./registry.js";
import { AgentPool, type AttemptResult, type OrchestratorTask } from "./runtime.js";

const TASKS: OrchestratorTask[] = [
  {
    id: "T1",
    kind: "docs",
    prompt: "Explique em no máximo 3 bullets o que um cliente ACP precisa implementar para conversar com um agente.",
  },
  {
    id: "T2",
    kind: "code",
    prompt:
      "Escreva uma função TypeScript pura slugify(title: string): string e mostre 3 exemplos de entrada e saída. Responda só com o código e os exemplos.",
  },
  {
    id: "T3",
    kind: "review",
    prompt:
      "Liste 2 riscos de um orquestrador aprovar automaticamente toda session/request_permission, em uma frase cada.",
  },
];

interface AttemptRecord {
  result: AttemptResult;
  decision: string;
}

interface TaskReport {
  task: OrchestratorTask;
  attempts: AttemptRecord[];
}

type NextStep =
  | { action: "done"; decision: string }
  | { action: "retry"; decision: string }
  | { action: "escalate"; decision: string };

async function main(): Promise<void> {
  const registry = loadRegistry(join(dirname(fileURLToPath(import.meta.url)), "agents.json"));
  const override = readAgentOverrideFromArgv(registry);
  overrideAllRoutes(registry, override.worker, override.escalation);
  printRoutingPlan(registry);

  const pool = new AgentPool(registry);
  let exitCode = 0;
  try {
    const reports = await runConcurrently(TASKS, registry.policy.concurrency, (task) =>
      executeTaskWithPolicy(task, registry, pool),
    );
    printFinalReport(reports);
  } catch (err) {
    console.error(`[erro] ${err instanceof Error ? err.message : String(err)}`);
    exitCode = 1;
  } finally {
    await pool.shutdown();
    process.exit(exitCode);
  }
}

function readAgentOverrideFromArgv(registry: AgentRegistry): { worker?: string; escalation?: string } {
  const names = process.argv.slice(2);
  for (const name of names) {
    if (!registry.agents[name]) {
      console.error(`uso: npm run m6-orchestrator [-- <agente> [<agenteDeEscalonamento>]]`);
      console.error(`  sem argumentos: usa as rotas do agents.json como estão`);
      console.error(`  com argumentos: força todas as rotas para os agentes indicados`);
      console.error(`  agentes registrados no agents.json: ${Object.keys(registry.agents).join(", ")}`);
      process.exit(1);
    }
  }
  return { worker: names[0], escalation: names[1] };
}

function printRoutingPlan(registry: AgentRegistry): void {
  console.log(`plano de roteamento (tipo de tarefa -> agente -> escalonamento):`);
  for (const [kind, route] of Object.entries(registry.routes)) {
    console.log(`  ${kind} -> ${route.agent} -> ${route.escalateTo}`);
  }
  console.log(`política: até ${registry.policy.concurrency} tarefas em paralelo, sessão nova por tentativa\n`);
}

async function executeTaskWithPolicy(
  task: OrchestratorTask,
  registry: AgentRegistry,
  pool: AgentPool,
): Promise<TaskReport> {
  const route = routeForTaskKind(registry, task.kind);
  const attempts: AttemptRecord[] = [];
  let agentName = route.agent;
  let attempt = 1;
  let escalated = false;
  for (;;) {
    console.log(`[${task.id}] tentativa ${attempt} em "${agentName}" (tipo "${task.kind}")`);
    const runtime = await pool.acquire(agentName);
    const result = await runtime.runTask(task);
    const step = decideNextStep(result, route, attempt, escalated, registry.policy.maxAttemptsPerAgent);
    console.log(`[${task.id}] stopReason "${result.stopReason}" -> ${step.decision}`);
    attempts.push({ result, decision: step.decision });
    if (step.action === "done") {
      return { task, attempts };
    }
    if (step.action === "retry") {
      attempt += 1;
      continue;
    }
    escalated = true;
    agentName = route.escalateTo;
    attempt = 1;
  }
}

function decideNextStep(
  result: AttemptResult,
  route: TaskRoute,
  attempt: number,
  escalated: boolean,
  maxAttemptsPerAgent: number,
): NextStep {
  if (result.cancelledByBudget) {
    return { action: "done", decision: "encerrada: orçamento da tarefa estourado (usage_update)" };
  }
  if (result.stopReason === "end_turn") {
    return { action: "done", decision: "concluída" };
  }
  if (result.stopReason === "max_turn_requests" && attempt < maxAttemptsPerAgent) {
    return { action: "retry", decision: "retry no mesmo agente" };
  }
  if (result.stopReason === "refusal" && !escalated && route.escalateTo !== result.agentName) {
    return { action: "escalate", decision: `escalonando para agente mais capaz: "${route.escalateTo}"` };
  }
  return { action: "done", decision: "encerrada sem sucesso" };
}

async function runConcurrently<Item, Output>(
  items: Item[],
  limit: number,
  run: (item: Item) => Promise<Output>,
): Promise<Output[]> {
  const results = new Array<Output>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await run(items[current]);
    }
  });
  await Promise.all(workers);
  return results;
}

function printFinalReport(reports: TaskReport[]): void {
  console.log(`\n===== relatório final: resultado e custo por tarefa =====`);
  console.table(reports.map(summarizeTask));
  console.log(`===== agregado por agente =====`);
  console.table(aggregateByAgent(reports));
  for (const report of reports) {
    printTaskDetails(report);
  }
}

function summarizeTask(report: TaskReport): Record<string, string | number> {
  const final = finalAttempt(report);
  return {
    tarefa: report.task.id,
    tipo: report.task.kind,
    agente: final.agentName,
    tentativas: report.attempts.length,
    stopReason: final.stopReason,
    contexto: `${final.usage.tokensUsed}/${final.usage.contextSize} tokens`,
    custo: formatCost(final),
    resposta: previewOf(final.answer),
  };
}

function aggregateByAgent(reports: TaskReport[]): Array<Record<string, string | number>> {
  const totals = new Map<string, { attempts: number; completedTurns: number; costAmount: number; costKnown: boolean }>();
  for (const report of reports) {
    for (const { result } of report.attempts) {
      const total = totals.get(result.agentName) ?? {
        attempts: 0,
        completedTurns: 0,
        costAmount: 0,
        costKnown: false,
      };
      total.attempts += 1;
      if (result.stopReason === "end_turn") {
        total.completedTurns += 1;
      }
      if (result.usage.cost) {
        total.costAmount += result.usage.cost.amount;
        total.costKnown = true;
      }
      totals.set(result.agentName, total);
    }
  }
  return [...totals.entries()].map(([agentName, total]) => ({
    agente: agentName,
    tentativas: total.attempts,
    "turnos concluídos": total.completedTurns,
    "custo total": total.costKnown ? total.costAmount.toFixed(4) : "não informado",
  }));
}

function printTaskDetails(report: TaskReport): void {
  const final = finalAttempt(report);
  console.log(`\n--- ${report.task.id} (${report.task.kind}) — resposta final via "${final.agentName}" ---`);
  for (const { result, decision } of report.attempts) {
    console.log(`  tentativa em "${result.agentName}": stopReason "${result.stopReason}" -> ${decision}`);
  }
  const answer = final.answer.trim();
  console.log(answer === "" ? "(sem resposta de texto)" : answer);
}

function finalAttempt(report: TaskReport): AttemptResult {
  return report.attempts[report.attempts.length - 1].result;
}

function formatCost(result: AttemptResult): string {
  const cost = result.usage.cost;
  if (!cost) {
    return "não informado";
  }
  return `${cost.amount.toFixed(4)} ${cost.currency}`;
}

function previewOf(answer: string): string {
  const flat = answer.replaceAll("\n", " ").trim();
  if (flat.length <= 60) {
    return flat;
  }
  return `${flat.slice(0, 57)}...`;
}

main();
