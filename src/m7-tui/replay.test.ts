import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { ClientEvent } from "./types";
import { createReplaySource, parseRecording } from "./replay";

// Roteiro com preâmbulo (nota + comandos) e um turno com update + permissão + stop.
const FULL_RECORDING = `
{"dt":0,"kind":"note","text":"synthetic"}
{"dt":0,"kind":"update","update":{"sessionUpdate":"available_commands_update","availableCommands":[{"name":"plan","description":"d"}]}}
{"dt":0,"kind":"prompt","text":"turno 1"}
{"dt":5000,"kind":"update","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"oi"},"messageId":"m1"}}
{"dt":100,"kind":"permission","params":{"sessionId":"s","toolCall":{"toolCallId":"t","title":"x"},"options":[{"optionId":"a","name":"A","kind":"allow_once"}]}}
{"dt":100,"kind":"stop","stopReason":"end_turn"}
`.trim();

// Roteiro sem preâmbulo: o relógio mockado começa limpo, isolando os atrasos do turno.
const CAPPED_DELAY_RECORDING = `
{"dt":0,"kind":"prompt","text":"t"}
{"dt":5000,"kind":"update","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"a"}}}
{"dt":100,"kind":"stop","stopReason":"end_turn"}
`.trim();

function setupReplay(script: string, speed?: number) {
  const events: ClientEvent[] = [];
  const source = createReplaySource(parseRecording(script), speed ? { speed } : {});
  source.subscribe((event) => events.push(event));
  return { events, source };
}

async function withMockTimers(run: () => void | Promise<void>): Promise<void> {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await run();
  } finally {
    mock.timers.reset();
  }
}

test("emite o preâmbulo ao primeiro subscribe", () => withMockTimers(() => {
    const { events } = setupReplay(FULL_RECORDING);
    mock.timers.tick(10);
    assert.deepEqual(events.map((e) => e.kind), ["note", "update"]);
}));

test("reproduz o turno com cap de 400 ms e pausa na permissão até o respond", () => withMockTimers(() => {
    const { events, source } = setupReplay(CAPPED_DELAY_RECORDING);
    source.prompt("");
    mock.timers.tick(399); // dt gravado é 5000, mas o cap segura em 400
    assert.equal(events.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(events.map((e) => e.kind), ["update"]);
}));

test("a permissão pausa o roteiro; o stop só vem depois do respond", () => withMockTimers(() => {
    const { events, source } = setupReplay(FULL_RECORDING);
    mock.timers.tick(10); // preâmbulo
    events.length = 0;
    source.prompt("");
    mock.timers.tick(10_000); // reproduz até a permissão e pausa
    assert.deepEqual(events.map((e) => e.kind), ["update", "permission"]);
    const perm = events[1];
    assert.equal(perm.kind, "permission");
    mock.timers.tick(10_000); // sem respond, nada avança
    assert.equal(events.length, 2);
    if (perm.kind === "permission") perm.respond({ outcome: "cancelled" });
    mock.timers.tick(10_000);
    assert.deepEqual(events.map((e) => e.kind), ["update", "permission", "stop"]);
}));

test("responder a permissão duas vezes não reproduz o resto em dobro", () => withMockTimers(() => {
    const { events, source } = setupReplay(FULL_RECORDING);
    mock.timers.tick(10);
    events.length = 0;
    source.prompt("");
    mock.timers.tick(10_000); // reproduz até a permissão
    const perm = events[1];
    assert.equal(perm.kind, "permission");
    if (perm.kind === "permission") {
      perm.respond({ outcome: "cancelled" });
      perm.respond({ outcome: "cancelled" }); // segunda resposta é ignorada
    }
    mock.timers.tick(10_000);
    assert.equal(events.filter((e) => e.kind === "stop").length, 1);
}));

test("--speed inválido (≤ 0) cai para velocidade 1", () => withMockTimers(() => {
    const { events, source } = setupReplay(CAPPED_DELAY_RECORDING, -3);
    source.prompt("");
    mock.timers.tick(399); // com speed 1 o cap ainda segura em 400
    assert.equal(events.length, 0);
    mock.timers.tick(1);
    assert.equal(events[0].kind, "update");
}));

test("--speed divide os atrasos do roteiro", () => withMockTimers(() => {
    const { events, source } = setupReplay(CAPPED_DELAY_RECORDING, 4);
    source.prompt("");
    mock.timers.tick(99); // 400 / 4 = 100
    assert.equal(events.length, 0);
    mock.timers.tick(1);
    assert.equal(events[0].kind, "update");
}));

test("prompt além dos turnos gravados emite a nota de fim", () => withMockTimers(() => {
    const { events, source } = setupReplay(CAPPED_DELAY_RECORDING);
    source.prompt("");
    mock.timers.tick(10_000); // esgota o único turno
    events.length = 0;
    source.prompt("");
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "note");
    assert.match(events[0].kind === "note" ? events[0].text : "", /fim do replay/);
}));

test("cancel interrompe a reprodução e emite stop cancelled", () => withMockTimers(() => {
    const { events, source } = setupReplay(CAPPED_DELAY_RECORDING);
    source.prompt("");
    source.cancel();
    const last = events.at(-1);
    assert.equal(last?.kind === "stop" && last.stopReason, "cancelled");
    events.length = 0;
    mock.timers.tick(10_000); // timers foram limpos: nada mais chega
    assert.equal(events.length, 0);
}));

test("newSession rebobina o roteiro e reemite o preâmbulo", () => withMockTimers(async () => {
    const { events, source } = setupReplay(FULL_RECORDING);
    mock.timers.tick(10);
    assert.equal(source.recordedPrompt, "turno 1");
    source.prompt("");
    assert.equal(source.recordedPrompt, null); // avançou o único turno
    events.length = 0;
    await source.newSession();
    mock.timers.tick(10);
    assert.equal(source.recordedPrompt, "turno 1"); // rebobinou
    assert.deepEqual(events.map((e) => e.kind), ["note", "update"]);
}));

test("setMode reflete o modo pedido via current_mode_update", () => withMockTimers(async () => {
    const { events, source } = setupReplay(FULL_RECORDING);
    await source.setMode("plan");
    assert.ok(events.some((e) => e.kind === "update" && e.update.sessionUpdate === "current_mode_update"));
}));
