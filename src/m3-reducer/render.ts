import type { PlanEntry, StopReason, ToolCallLocation, ToolCallStatus } from "@agentclientprotocol/sdk";
import type { SessionState, TokenUsage, ToolCallView } from "./reducer";

const TOOL_STATUS_ICON: Record<ToolCallStatus, string> = {
  pending: "…",
  in_progress: "▶",
  completed: "✔",
  failed: "✖",
};

const PLAN_STATUS_ICON: Record<PlanEntry["status"], string> = {
  pending: "○",
  in_progress: "◐",
  completed: "●",
};

export function renderLiveDelta(previous: SessionState, next: SessionState): void {
  renderMessageDelta(previous.agentMessage, next.agentMessage);
  renderThoughtDelta(previous.agentThought, next.agentThought);
  renderToolCallDelta(previous.toolCalls, next.toolCalls);
  if (next.plan !== previous.plan) renderPlan(next.plan);
  if (next.currentModeId !== previous.currentModeId) {
    logEvent(`🔀 modo corrente: ${next.currentModeId}`);
  }
  if (next.availableCommands !== previous.availableCommands) {
    logEvent(`⌨️ comandos disponíveis: ${next.availableCommands.map((command) => command.name).join(", ")}`);
  }
  if (next.usage && next.usage !== previous.usage) {
    logEvent(`📊 contexto: ${next.usage.used} de ${next.usage.size} tokens`);
  }
}

function renderMessageDelta(previous: string, next: string): void {
  if (next.length > previous.length) process.stdout.write(next.slice(previous.length));
}

function renderThoughtDelta(previous: string, next: string): void {
  if (next.length > previous.length) process.stderr.write(`\x1b[2m${next.slice(previous.length)}\x1b[0m`);
}

function renderToolCallDelta(previous: ToolCallView[], next: ToolCallView[]): void {
  for (const call of next) {
    const before = previous.find((entry) => entry.toolCallId === call.toolCallId);
    if (!before) {
      logEvent(`🔧 ${TOOL_STATUS_ICON[call.status]} [${call.kind ?? "?"}] ${call.title}`);
    } else if (before.status !== call.status) {
      logEvent(`🔧 ${TOOL_STATUS_ICON[call.status]} ${call.title}: ${before.status} → ${call.status}`);
    }
  }
}

function renderPlan(plan: PlanEntry[]): void {
  logEvent(`📋 plano (${countCompleted(plan)}/${plan.length} concluídos):`);
  for (const entry of plan) {
    console.log(`   ${PLAN_STATUS_ICON[entry.status]} ${entry.content}`);
  }
}

export function printTurnReport(state: SessionState, stopReason: StopReason): void {
  console.log(`\n\n🏁 fim do turno — stopReason: ${stopReason}`);
  console.log(`   ${describeStopReason(stopReason)}`);
  printToolTimeline(state.toolCalls);
  printTouchedFiles(state.toolCalls);
  printFinalPlan(state.plan);
  printTokenUsage(state.usage);
}

export function describeStopReason(stopReason: StopReason): string {
  switch (stopReason) {
    case "end_turn":
      return "o agente concluiu o turno normalmente — caminho feliz, nada a fazer";
    case "max_tokens":
      return "limite de tokens atingido — o orquestrador decide entre compactar o contexto ou abrir nova sessão";
    case "max_turn_requests":
      return "limite de requests do agente no turno — o orquestrador decide se envia novo prompt para continuar";
    case "refusal":
      return "o agente recusou continuar — trate como resposta legítima do agente, não como erro de protocolo";
    case "cancelled":
      return "turno cancelado pelo cliente via session/cancel — o estado parcial acumulado continua válido";
  }
}

function printToolTimeline(toolCalls: ToolCallView[]): void {
  if (toolCalls.length === 0) {
    console.log("\n🔧 nenhuma tool call neste turno");
    return;
  }
  console.log(`\n🔧 linha do tempo de tool calls (${toolCalls.length}):`);
  for (const call of toolCalls) {
    console.log(`   ${TOOL_STATUS_ICON[call.status]} [${call.kind ?? "?"}] ${call.title} (${call.status})`);
    for (const location of call.locations) {
      console.log(`      ↳ ${formatLocation(location)}`);
    }
  }
}

function printTouchedFiles(toolCalls: ToolCallView[]): void {
  const paths = new Set<string>();
  for (const call of toolCalls) {
    for (const location of call.locations) {
      paths.add(location.path);
    }
  }
  if (paths.size === 0) {
    console.log("\n📁 nenhum arquivo tocado (nenhuma location reportada)");
    return;
  }
  console.log(`\n📁 arquivos tocados via locations (${paths.size}):`);
  for (const path of [...paths].sort()) {
    console.log(`   ${path}`);
  }
}

function printFinalPlan(plan: PlanEntry[]): void {
  if (plan.length === 0) {
    console.log("\n📋 o agente não publicou plano neste turno");
    return;
  }
  console.log(`\n📋 plano final (${countCompleted(plan)}/${plan.length} concluídos):`);
  for (const entry of plan) {
    console.log(`   ${PLAN_STATUS_ICON[entry.status]} [${entry.priority}] ${entry.content}`);
  }
}

function printTokenUsage(usage: TokenUsage | null): void {
  if (!usage) {
    console.log("\n📊 o agente não enviou usage_update neste turno");
    return;
  }
  console.log(`\n📊 tokens: ${usage.used} usados de ${usage.size} na janela de contexto`);
}

function formatLocation(location: ToolCallLocation): string {
  return location.line == null ? location.path : `${location.path}:${location.line}`;
}

function countCompleted(plan: PlanEntry[]): number {
  return plan.filter((entry) => entry.status === "completed").length;
}

function logEvent(line: string): void {
  process.stdout.write(`\n${line}\n`);
}
