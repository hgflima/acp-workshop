import { spawn, type ChildProcess } from "node:child_process";
import { Writable, Readable } from "node:stream";
import { resolve } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import type { AgentEntry, AgentRegistry, BudgetPolicy, ExpectedCapabilities } from "./registry.js";

const HANDSHAKE_TIMEOUT_MS = 30_000;

export interface OrchestratorTask {
  id: string;
  kind: string;
  prompt: string;
}

export interface TaskUsage {
  tokensUsed: number;
  contextSize: number;
  cost?: { amount: number; currency: string };
}

export interface AttemptResult {
  agentName: string;
  stopReason: acp.StopReason;
  answer: string;
  usage: TaskUsage;
  cancelledByBudget: boolean;
}

export class AgentRuntime {
  private constructor(
    readonly name: string,
    private readonly child: ChildProcess,
    private readonly connection: acp.ClientConnection,
    private readonly budget: BudgetPolicy,
    private readonly cancelledSessions: Set<string>,
  ) {}

  static async start(name: string, entry: AgentEntry, budget: BudgetPolicy): Promise<AgentRuntime> {
    const child = spawn(runnableCommand(entry.command), entry.args, {
      stdio: ["pipe", "pipe", "inherit"],
      env: { ...process.env, ...entry.env },
    });
    child.on("error", (err) => {
      console.error(`[${name}] não consegui subir "${entry.command}": ${err.message}`);
      console.error(`[${name}] como instalar: ${entry.install}`);
      process.exit(1);
    });

    const cancelledSessions = new Set<string>();
    const input = Writable.toWeb(child.stdin!);
    const output = Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>;
    const connection = acp
      .client({ name: "m6-orchestrator" })
      .onRequest(acp.methods.client.session.requestPermission, (ctx) => {
        if (cancelledSessions.has(ctx.params.sessionId)) {
          return { outcome: { outcome: "cancelled" } };
        }
        const options = ctx.params.options;
        const chosen =
          options.find((o) => o.kind === "allow_once" || o.kind === "allow_always") ?? options[0];
        return { outcome: { outcome: "selected", optionId: chosen.optionId } };
      })
      .onRequest(acp.methods.client.fs.readTextFile, () => ({ content: "" }))
      .onRequest(acp.methods.client.fs.writeTextFile, () => ({}))
      .connect(acp.ndJsonStream(input, output));

    const runtime = new AgentRuntime(name, child, connection, budget, cancelledSessions);
    await runtime.handshake(entry);
    return runtime;
  }

  private async handshake(entry: AgentEntry): Promise<void> {
    const init = await withTimeout(
      this.connection.agent.request(acp.methods.agent.initialize, {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "m6-orchestrator", title: "Orquestrador M6", version: "1.0.0" },
      }),
      HANDSHAKE_TIMEOUT_MS,
      `initialize de "${this.name}"`,
    );
    const announcedName = init.agentInfo?.name ?? this.name;
    console.log(`[${this.name}] conectado — protocolo v${init.protocolVersion}, agente: ${announcedName}`);
    warnOnCapabilityGaps(this.name, entry.expectedCapabilities, init);
    await this.authenticateIfOffered(init, entry);
  }

  private async authenticateIfOffered(init: acp.InitializeResponse, entry: AgentEntry): Promise<void> {
    const methodIds = (init.authMethods ?? []).map((method) => method.id);
    if (methodIds.length === 0) {
      return;
    }
    for (const methodId of methodIds) {
      try {
        await withTimeout(
          this.connection.agent.request(acp.methods.agent.authenticate, { methodId }),
          HANDSHAKE_TIMEOUT_MS,
          `authenticate de "${this.name}"`,
        );
        console.log(`[${this.name}] autenticado via "${methodId}"`);
        return;
      } catch {
        continue;
      }
    }
    throw new Error(`nenhum método de auth funcionou para "${this.name}" — ${entry.install}`);
  }

  async runTask(task: OrchestratorTask): Promise<AttemptResult> {
    return this.connection.agent.buildSession(resolve(process.cwd())).withSession(async (session) => {
      session.prompt(task.prompt);
      let answer = "";
      let cancelledByBudget = false;
      const usage: TaskUsage = { tokensUsed: 0, contextSize: 0 };
      for (;;) {
        const message = await session.nextUpdate();
        if (message.kind === "stop") {
          return { agentName: this.name, stopReason: message.stopReason, answer, usage, cancelledByBudget };
        }
        answer += answerTextOf(message.update);
        absorbUsage(message.update, usage);
        if (!cancelledByBudget && exceedsBudget(usage, this.budget)) {
          cancelledByBudget = true;
          this.cancelledSessions.add(session.sessionId);
          console.log(`[${this.name}] ${task.id}: orçamento estourado — enviando session/cancel`);
          await this.connection.agent.notify(acp.methods.agent.session.cancel, { sessionId: session.sessionId });
        }
      }
    });
  }

  close(): void {
    this.connection.close();
    this.child.kill();
  }
}

export class AgentPool {
  private readonly running = new Map<string, Promise<AgentRuntime>>();

  constructor(private readonly registry: AgentRegistry) {}

  acquire(name: string): Promise<AgentRuntime> {
    const existing = this.running.get(name);
    if (existing) {
      return existing;
    }
    const entry = this.registry.agents[name];
    if (!entry) {
      throw new Error(`agente "${name}" não existe no agents.json`);
    }
    console.log(`[pool] subindo "${name}": ${entry.command} ${entry.args.join(" ")}`);
    const starting = AgentRuntime.start(name, entry, this.registry.policy.budget);
    this.running.set(name, starting);
    return starting;
  }

  async shutdown(): Promise<void> {
    for (const starting of this.running.values()) {
      try {
        (await starting).close();
      } catch {
        continue;
      }
    }
  }
}

function runnableCommand(command: string): string {
  if (command === "npx" && process.platform === "win32") {
    return "npx.cmd";
  }
  return command;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`timeout de ${ms}ms em ${label} — o adapter não respondeu`)), ms).unref(),
    ),
  ]);
}

function warnOnCapabilityGaps(name: string, expected: ExpectedCapabilities, init: acp.InitializeResponse): void {
  const announced = init.agentCapabilities;
  const prompt = announced?.promptCapabilities;
  const gaps: string[] = [];
  if (expected.loadSession && !announced?.loadSession) {
    gaps.push("loadSession");
  }
  if (expected.image && !prompt?.image) {
    gaps.push("promptCapabilities.image");
  }
  if (expected.audio && !prompt?.audio) {
    gaps.push("promptCapabilities.audio");
  }
  if (expected.embeddedContext && !prompt?.embeddedContext) {
    gaps.push("promptCapabilities.embeddedContext");
  }
  if (gaps.length > 0) {
    console.warn(`[${name}] aviso: agents.json espera capabilities que o agente não anunciou: ${gaps.join(", ")}`);
  }
}

function answerTextOf(update: acp.SessionUpdate): string {
  if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
    return update.content.text;
  }
  return "";
}

function absorbUsage(update: acp.SessionUpdate, usage: TaskUsage): void {
  if (update.sessionUpdate !== "usage_update") {
    return;
  }
  usage.tokensUsed = update.used;
  usage.contextSize = update.size;
  if (update.cost) {
    usage.cost = { amount: update.cost.amount, currency: update.cost.currency };
  }
}

function exceedsBudget(usage: TaskUsage, budget: BudgetPolicy): boolean {
  if (usage.cost && usage.cost.amount > budget.maxCostPerTask) {
    return true;
  }
  return usage.contextSize > 0 && usage.tokensUsed / usage.contextSize > budget.maxContextRatioPerTask;
}
