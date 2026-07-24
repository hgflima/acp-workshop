import assert from "node:assert/strict";
import test from "node:test";
import type * as acp from "@agentclientprotocol/sdk";
import type { ClientEvent, TranscriptItem, TranscriptState } from "./types";
import { emptyTranscriptState, reduceTranscript, splitClosedAndLive } from "./transcript";

const update = (value: acp.SessionUpdate): ClientEvent => ({ kind: "update", update: value });
const message = (text: string, messageId: string | null = null): ClientEvent =>
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text }, messageId });
const thought = (text: string, messageId: string | null = null): ClientEvent =>
  update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text }, messageId });
const tool = (fields: acp.ToolCall): ClientEvent => update({ sessionUpdate: "tool_call", ...fields });
const toolUpdate = (fields: acp.ToolCallUpdate): ClientEvent =>
  update({ sessionUpdate: "tool_call_update", ...fields });
const planEntry = (content: string, status: acp.PlanEntryStatus): acp.PlanEntry =>
  ({ content, priority: "medium", status });
const plan = (...entries: acp.PlanEntry[]): ClientEvent => update({ sessionUpdate: "plan", entries });
const usage = (used: number, size: number, cost?: acp.Cost): ClientEvent =>
  update({ sessionUpdate: "usage_update", used, size, cost });
const note = (text: string): ClientEvent => ({ kind: "note", text });
const stop = (): ClientEvent => ({ kind: "stop", stopReason: "end_turn" });
const run = (events: ClientEvent[], start = emptyTranscriptState()): TranscriptState =>
  events.reduce(reduceTranscript, start);
function itemsOf<K extends TranscriptItem["kind"]>(state: TranscriptState, kind: K) {
  return state.items.filter((item): item is Extract<TranscriptItem, { kind: K }> => item.kind === kind);
}

test("agrupa chunks pela fronteira de mensagem e preserva a ordem", () => {
  const fallback = itemsOf(run([message("Olá "), message("mundo")]), "message");
  assert.deepEqual(fallback.map(({ text, open }) => ({ text, open })), [{ text: "Olá mundo", open: true }]);
  const identified = itemsOf(run([message("a", "m1"), message("b", "m1"), message("c", "m2")]), "message");
  assert.deepEqual(identified.map(({ messageId, text, open }) => ({ messageId, text, open })), [
    { messageId: "m1", text: "ab", open: false },
    { messageId: "m2", text: "c", open: true },
  ]);
  const alternating = run([thought("penso"), message("respondo")]);
  assert.deepEqual(alternating.items.map(({ kind }) => kind), ["thought", "message"]);
  assert.equal(itemsOf(alternating, "thought")[0].open, false);
  const afterStop = itemsOf(run([message("turno 1"), stop(), message("turno 2")]), "message");
  assert.deepEqual(afterStop.map(({ text, open }) => ({ text, open })), [
    { text: "turno 1", open: false }, { text: "turno 2", open: true },
  ]);
});

test("insere, substitui e atualiza ferramentas sem duplicar locais", () => {
  const state = run([
    message("antes"), tool({ toolCallId: "t1", title: "Read", locations: [{ path: "c.ts", line: 5 }] }), message("depois"),
    tool({ toolCallId: "t1", title: "Read again", kind: "read", status: "in_progress" }),
    toolUpdate({ toolCallId: "t1", title: "Run", kind: "execute", status: "completed",
      locations: [{ path: "a.ts" }, { path: "a.ts", line: 20 }] }),
    toolUpdate({ toolCallId: "t1", locations: [{ path: "a.ts" }, { path: "b.ts" }] }),
  ]);
  assert.deepEqual(state.items.slice(0, 3).map(({ kind }) => kind), ["message", "tool", "message"]);
  assert.equal(itemsOf(state, "message")[0].open, false);
  assert.deepEqual(itemsOf(state, "tool")[0], {
    kind: "tool", id: "t1", title: "Run", tool: "execute", status: "completed",
    locations: [{ path: "a.ts" }, { path: "a.ts", line: 20 }, { path: "b.ts" }],
  });
  const unannounced = itemsOf(run([toolUpdate({ toolCallId: "t9", status: "in_progress" })]), "tool")[0];
  assert.deepEqual(unannounced, { kind: "tool", id: "t9", title: "ferramenta sem anúncio prévio",
    tool: null, status: "in_progress", locations: [] });
  assert.equal(run([tool({ toolCallId: "x", title: "x", status: "in_progress" })]).turn, "executando");
});

test("ignora updates sem conteúdo textual e updates desconhecidos", () => {
  const image = { type: "image", data: "AA==", mimeType: "image/png" } as const;
  assert.deepEqual(run([update({ sessionUpdate: "agent_message_chunk", content: image })]), emptyTranscriptState());
  const thinking = run([update({ sessionUpdate: "agent_thought_chunk", content: image })]);
  assert.equal(thinking.observed.thought, true);
  assert.equal(thinking.turn, "pensando");
  const start = run([message("a")]);
  const unknown = update({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "x" } });
  assert.deepEqual(reduceTranscript(start, unknown), start);
  assert.deepEqual(reduceTranscript(start, { kind: "stderr", line: "boom" }), start);
  assert.deepEqual(reduceTranscript(start, { kind: "fatal", message: "morreu" }), start);
});

test("projeta plano, uso, modo, comandos, notas e permissões", () => {
  const cost: acp.Cost = { amount: 0.02, currency: "USD" };
  assert.deepEqual(run([usage(10, 100)]).usage, { used: 10, size: 100, cost: null });
  const state = run([
    plan(planEntry("ler", "in_progress")), plan(planEntry("ler", "completed")),
    plan(planEntry("explicar", "pending")), usage(10, 100), usage(20, 200, cost),
    update({ sessionUpdate: "current_mode_update", currentModeId: "plan" }),
    update({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "plan", description: "planeja" }] }),
    note("sessão encerrada"),
    { kind: "permission", id: "p1", params: {} as acp.RequestPermissionRequest, respond: () => {} },
  ]);
  assert.equal(itemsOf(state, "plan").length, 2);
  assert.equal(itemsOf(state, "plan")[0].entries[0].status, "completed");
  assert.deepEqual(state.usage, { used: 20, size: 200, cost });
  assert.deepEqual([state.currentModeId, state.availableCommands[0].name, state.turn], ["plan", "plan", "aguardando"]);
  assert.deepEqual(state.observed, { thought: false, plan: true, usage: true, commands: true });
  assert.equal(itemsOf(state, "system")[0].text, "sessão encerrada");
});

test("emite a nota de degradação apenas no primeiro stop", () => {
  const missingMany = run([message("oi"), stop(), stop()]);
  assert.equal(itemsOf(missingMany, "system").length, 1);
  assert.equal(itemsOf(missingMany, "system")[0].text,
    "ℹ este agente não emitiu pensamento, plano, uso de tokens nem comandos neste turno");
  assert.deepEqual([missingMany.degradationNoted, missingMany.turn], [true, "ocioso"]);
  const missingOne = run([thought("t"), plan(planEntry("a", "completed")), usage(1, 2), stop()]);
  assert.equal(itemsOf(missingOne, "system")[0].text, "ℹ este agente não emitiu comandos neste turno");
  const complete = run([thought("t"), plan(planEntry("a", "completed")), usage(1, 2),
    update({ sessionUpdate: "available_commands_update", availableCommands: [] }), stop()]);
  assert.equal(itemsOf(complete, "system").length, 0);
  assert.equal(complete.degradationNoted, true);
});

test("separa somente o prefixo terminal", () => {
  const blocked = run([tool({ toolCallId: "t1", title: "x", status: "pending" }), message("depois")]);
  assert.deepEqual(splitClosedAndLive(blocked.items).map(({ length }) => length), [0, 2]);
  const streaming = run([thought("t"), message("m")]);
  assert.deepEqual(splitClosedAndLive(streaming.items).map(({ length }) => length), [1, 1]);
  const terminal: TranscriptItem[] = [
    { kind: "user", id: "u", text: "oi" }, { kind: "system", id: "s", text: "nota" },
    { kind: "message", id: "m", messageId: null, text: "m", open: false },
    { kind: "thought", id: "t", messageId: null, text: "t", open: false },
    { kind: "tool", id: "ok", title: "ok", tool: null, status: "completed", locations: [] },
    { kind: "tool", id: "fail", title: "fail", tool: null, status: "failed", locations: [] },
    { kind: "plan", id: "p", entries: [planEntry("a", "completed")] },
  ];
  assert.deepEqual(splitClosedAndLive(terminal).map(({ length }) => length), [7, 0]);
  assert.deepEqual(splitClosedAndLive([]), [[], []]);
});

test("o prefixo fechado é monotônico durante um turno", () => {
  const events: ClientEvent[] = [
    note("fixture sintética — escrita à mão"), thought("Vou ", "th1"), thought("analisar", "th1"),
    message("O reducer projeta ", "m1"), tool({ toolCallId: "t1", title: "Read", kind: "read", status: "pending" }),
    toolUpdate({ toolCallId: "t1", status: "in_progress" }), plan(planEntry("ler", "in_progress")),
    toolUpdate({ toolCallId: "t1", status: "completed", locations: [{ path: "reducer.ts" }] }),
    message("uma união ", "m2"), message("discriminada.", "m2"), plan(planEntry("ler", "completed")),
    usage(1200, 200000, { amount: 0.02, currency: "USD" }),
    update({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "plan", description: "planeja" }] }), stop(),
  ];
  let state = emptyTranscriptState();
  let previous: TranscriptItem[] = [];
  for (const event of events) {
    state = reduceTranscript(state, event);
    const [closed] = splitClosedAndLive(state.items);
    assert.deepEqual(closed.slice(0, previous.length), previous);
    previous = closed;
  }
  const [closed, live] = splitClosedAndLive(state.items);
  assert.deepEqual([closed.length, live.length], [6, 0]);
});
