import type { PlanEntry, SessionUpdate, ToolCall, ToolCallLocation, ToolCallStatus, ToolCallUpdate } from "@agentclientprotocol/sdk";
import type { ClientEvent, ObservedKinds, TranscriptItem, TranscriptState } from "./types";

type StreamItem = Extract<TranscriptItem, { kind: "message" | "thought" }>;
type ToolItem = Extract<TranscriptItem, { kind: "tool" }>;
type StreamKind = "message" | "thought";
const OBSERVED_KIND_LABELS = [
  ["thought", "pensamento"], ["plan", "plano"],
  ["usage", "uso de tokens"], ["commands", "comandos"],
] as const;
export function emptyTranscriptState(): TranscriptState {
  return {
    items: [], turn: "ocioso", usage: null,
    availableCommands: [], currentModeId: null,
    observed: { thought: false, plan: false, usage: false, commands: false },
    degradationNoted: false,
  };
}
export function reduceTranscript(state: TranscriptState, event: ClientEvent): TranscriptState {
  switch (event.kind) {
    case "update":
      return reduceUpdate(state, event.update);
    case "stop":
      return reduceStop(state);
    case "permission":
      return { ...state, turn: "aguardando" };
    case "note":
      return appendSystemItem(state, event.text);
    default:
      return state; // stderr e fatal são diagnóstico, não item de transcript
  }
}
function reduceUpdate(state: TranscriptState, update: SessionUpdate): TranscriptState {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      return update.content.type === "text"
        ? appendChunk(state, "message", update.messageId ?? null, update.content.text)
        : state;
    case "agent_thought_chunk": {
      const thinking = observe(state, "thought", "pensando");
      return update.content.type === "text"
        ? appendChunk(thinking, "thought", update.messageId ?? null, update.content.text)
        : thinking;
    }
    case "tool_call":
      return applyToolItems(state, startTool(closeOpen(state.items), update), update.status);
    case "tool_call_update":
      return applyToolItems(state, updateTool(state.items, update), update.status);
    case "plan":
      return {
        ...observe(state, "plan"),
        items: setPlan(closeOpen(state.items), update.entries),
      };
    case "usage_update":
      return {
        ...observe(state, "usage"),
        usage: { used: update.used, size: update.size, cost: update.cost ?? null },
      };
    case "current_mode_update":
      return { ...state, currentModeId: update.currentModeId };
    case "available_commands_update":
      return { ...observe(state, "commands"), availableCommands: update.availableCommands };
    default:
      return state; // plan_update, plan_removed, user_message_chunk, … (tolerância do M3)
  }
}
function observe(state: TranscriptState, kind: keyof ObservedKinds, turn = state.turn): TranscriptState {
  return { ...state, turn, observed: { ...state.observed, [kind]: true } };
}
function applyToolItems(state: TranscriptState, items: TranscriptItem[], status: ToolCallStatus | null | undefined): TranscriptState {
  return { ...state, items, turn: status === "in_progress" ? "executando" : state.turn };
}
// Fronteira de item (DD3): messageId quando houver, alternância como fallback de degradação.
function appendChunk(state: TranscriptState, kind: StreamKind, messageId: string | null, text: string): TranscriptState {
  const last = state.items[state.items.length - 1];
  if (canAppend(last, kind, messageId)) {
    const merged = { ...last, text: last.text + text };
    return { ...state, items: [...state.items.slice(0, -1), merged] };
  }
  const closed = closeOpen(state.items);
  const item: StreamItem = { kind, id: `${kind}-${closed.length}`, messageId, text, open: true };
  return { ...state, items: [...closed, item] };
}
function canAppend(item: TranscriptItem | undefined, kind: StreamKind, messageId: string | null): item is StreamItem {
  return isStreamItem(item) && item.kind === kind && item.open &&
    (messageId === null || item.messageId === messageId);
}
function closeOpen(items: TranscriptItem[]): TranscriptItem[] {
  return items.map((item) => (isStreamItem(item) && item.open ? { ...item, open: false } : item));
}
function isStreamItem(item: TranscriptItem | undefined): item is StreamItem {
  return item?.kind === "message" || item?.kind === "thought";
}
function upsertTool(items: TranscriptItem[], id: string, build: (prev: ToolItem | null) => ToolItem): TranscriptItem[] {
  const matches = (item: TranscriptItem): item is ToolItem => item.kind === "tool" && item.id === id;
  const previous = items.find(matches) ?? null;
  const item = build(previous);
  return previous ? items.map((current) => (matches(current) ? item : current)) : [...items, item];
}
function startTool(items: TranscriptItem[], call: ToolCall): TranscriptItem[] {
  return upsertTool(items, call.toolCallId, () => ({
    kind: "tool", id: call.toolCallId, title: call.title,
    tool: call.kind ?? null, status: call.status ?? "pending", locations: call.locations ?? [],
  }));
}
function updateTool(items: TranscriptItem[], update: ToolCallUpdate): TranscriptItem[] {
  return upsertTool(items, update.toolCallId, (prev) => {
    const base: ToolItem =
      prev ?? { kind: "tool", id: update.toolCallId, title: "ferramenta sem anúncio prévio", tool: null, status: "pending", locations: [] };
    return {
      ...base,
      title: update.title ?? base.title,
      tool: update.kind ?? base.tool,
      status: update.status ?? base.status,
      locations: mergeLocations(base.locations, update.locations),
    };
  });
}
function mergeLocations(known: ToolCallLocation[], incoming: ToolCallLocation[] | null | undefined): ToolCallLocation[] {
  if (!incoming) return known;
  const merged = [...known];
  for (const location of incoming) {
    const alreadyKnown = merged.some(
      (item) => item.path === location.path && (item.line ?? null) === (location.line ?? null),
    );
    if (!alreadyKnown) merged.push(location);
  }
  return merged;
}
// Plano: um item atualizável; plano já completo não é mutado (preserva a monotonicidade de DD4).
function setPlan(items: TranscriptItem[], entries: PlanEntry[]): TranscriptItem[] {
  const openPlan = items.findIndex((item) => item.kind === "plan" && !item.entries.every((entry) => entry.status === "completed"));
  if (openPlan >= 0) return items.map((item, index) => (index === openPlan && item.kind === "plan" ? { ...item, entries } : item));
  return [...items, { kind: "plan", id: `plan-${items.length}`, entries }];
}
function reduceStop(state: TranscriptState): TranscriptState {
  const idle: TranscriptState = { ...state, items: closeOpen(state.items), turn: "ocioso" };
  if (idle.degradationNoted) return idle;
  const noted: TranscriptState = { ...idle, degradationNoted: true };
  const missing = missingKinds(state.observed);
  if (missing.length === 0) return noted;
  return appendSystemItem(noted, degradationText(missing));
}
function missingKinds(observed: ObservedKinds): string[] {
  return OBSERVED_KIND_LABELS
    .filter(([kind]) => !observed[kind])
    .map(([, label]) => label);
}
function degradationText(missing: string[]): string {
  const list =
    missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} nem ${missing[missing.length - 1]}`;
  return `ℹ este agente não emitiu ${list} neste turno`;
}
function appendSystemItem(state: TranscriptState, text: string): TranscriptState {
  const item: TranscriptItem = { kind: "system", id: `system-${state.items.length}`, text };
  return { ...state, items: [...state.items, item] };
}
// Barreira de prefixo (DD4): um item só migra quando ele e todos os anteriores são terminais.
export function splitClosedAndLive(items: TranscriptItem[]): [TranscriptItem[], TranscriptItem[]] {
  let boundary = 0;
  for (const item of items) {
    if (!isTerminal(item)) break;
    boundary += 1;
  }
  return [items.slice(0, boundary), items.slice(boundary)];
}
function isTerminal(item: TranscriptItem): boolean {
  switch (item.kind) {
    case "user":
    case "system":
      return true;
    case "message":
    case "thought":
      return !item.open;
    case "tool":
      return item.status === "completed" || item.status === "failed";
    case "plan":
      return item.entries.every((e) => e.status === "completed");
  }
}
