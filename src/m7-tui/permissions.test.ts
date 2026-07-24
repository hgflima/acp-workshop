import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import type * as acp from "@agentclientprotocol/sdk";
import { emptyTranscriptState, reduceTranscript } from "./transcript";
import type { TranscriptState } from "./types";
import { eventFromRecorded, parseRecordedLine, parseRecording, readRecording } from "./replay";
import type { RecordedLine } from "./replay";

const jsonl = (obj: object): string => JSON.stringify(obj);
const fixture = (name: string): string => join(import.meta.dirname, "fixtures", name);

// Alimenta os envelopes em reduceTranscript pulando os marcadores de turno (`prompt`).
function replayInto(lines: RecordedLine[]): TranscriptState {
  let state = emptyTranscriptState();
  for (const line of lines) {
    const event = eventFromRecorded(line, () => {}, "p");
    if (event) state = reduceTranscript(state, event);
  }
  return state;
}

test("parseRecordedLine desserializa uma linha válida de cada kind", () => {
  assert.deepEqual(parseRecordedLine(jsonl({ dt: 0, kind: "prompt", text: "oi" })),
    { dt: 0, kind: "prompt", text: "oi" });
  assert.deepEqual(parseRecordedLine(jsonl({ dt: 5, kind: "note", text: "nota" })),
    { dt: 5, kind: "note", text: "nota" });
  assert.deepEqual(parseRecordedLine(jsonl({ dt: 5, kind: "stderr", line: "aviso do agente" })),
    { dt: 5, kind: "stderr", line: "aviso do agente" });
  assert.deepEqual(parseRecordedLine(jsonl({ dt: 9, kind: "stop", stopReason: "cancelled" })),
    { dt: 9, kind: "stop", stopReason: "cancelled" });
  const upd = { dt: 3, kind: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "x" } } };
  assert.deepEqual(parseRecordedLine(jsonl(upd)), upd);
  const perm = { dt: 7, kind: "permission", params: { sessionId: "s1", toolCall: { toolCallId: "t1", title: "x" }, options: [] } };
  assert.deepEqual(parseRecordedLine(jsonl(perm)), perm);
});

test("parseRecordedLine rejeita linha malformada com mensagem em pt-BR", () => {
  assert.throws(() => parseRecordedLine("{ isso não é json"), /não é JSON válido/);
  assert.throws(() => parseRecordedLine("5"), /objeto JSON/);
  assert.throws(() => parseRecordedLine("null"), /objeto JSON/);
  assert.throws(() => parseRecordedLine("[]"), /objeto JSON/);
  assert.throws(() => parseRecordedLine(jsonl({ kind: "note", text: "x" })), /`dt`/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: -1, kind: "note", text: "x" })), /`dt`/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "prompt" })), /`text`/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "stop", stopReason: "explodiu" })), /stopReason/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "stop" })), /stopReason/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "update", update: {} })), /sessionUpdate/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "update", update: "x" })), /objeto JSON/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "permission", params: {} })), /toolCall/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "permission", params: { toolCall: {} } })), /options/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "permission", params: "x" })), /objeto JSON/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0, kind: "cabou" })), /kind de replay desconhecido/);
  assert.throws(() => parseRecordedLine(jsonl({ dt: 0 })), /kind de replay desconhecido/);
});

test("eventFromRecorded converte cada kind e trata o prompt como marcador", () => {
  const respond = () => {};
  assert.equal(eventFromRecorded({ dt: 0, kind: "prompt", text: "x" }, respond, "id"), null);
  assert.deepEqual(eventFromRecorded({ dt: 0, kind: "note", text: "n" }, respond, "id"),
    { kind: "note", text: "n" });
  assert.deepEqual(eventFromRecorded({ dt: 0, kind: "stderr", line: "erro" }, respond, "id"),
    { kind: "stderr", line: "erro" });
  assert.deepEqual(eventFromRecorded({ dt: 0, kind: "stop", stopReason: "end_turn" }, respond, "id"),
    { kind: "stop", stopReason: "end_turn" });
  const upd: acp.SessionUpdate = { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "x" } };
  assert.deepEqual(eventFromRecorded({ dt: 0, kind: "update", update: upd }, respond, "id"),
    { kind: "update", update: upd });
  const params: acp.RequestPermissionRequest = { sessionId: "s", toolCall: { toolCallId: "t" }, options: [] };
  const perm = eventFromRecorded({ dt: 0, kind: "permission", params }, respond, "id");
  assert.equal(perm?.kind === "permission" && perm.id, "id");
});

test("parseRecording ignora linhas em branco e desserializa o restante", () => {
  const lines = parseRecording('\n{"dt":0,"kind":"prompt","text":"a"}\n\n  \n{"dt":1,"kind":"stop","stopReason":"end_turn"}\n');
  assert.deepEqual(lines.map((l) => l.kind), ["prompt", "stop"]);
});

test("a fixture rica parseia linha a linha e produz um transcript não-vazio", () => {
  const lines = readRecording(fixture("turno-rico.jsonl"));
  assert.equal(lines[0].kind, "note");
  const state = replayInto(lines);
  assert.ok(state.items.length > 0);
  // Cobre as classes que a fixture promete: pensamento, plano, ferramentas e uso.
  assert.deepEqual(state.observed, { thought: true, plan: true, usage: true, commands: true });
  assert.ok(state.items.some((item) => item.kind === "tool"));
  assert.ok(state.items.some((item) => item.kind === "plan"));
});

test("a fixture mínima só emite mensagens e dispara a nota de degradação", () => {
  const lines = readRecording(fixture("turno-minimo.jsonl"));
  assert.equal(lines.filter((l) => l.kind === "prompt").length, 2);
  const state = replayInto(lines);
  assert.ok(state.items.length > 0);
  assert.deepEqual(state.observed, { thought: false, plan: false, usage: false, commands: false });
  const systems = state.items.filter((item) => item.kind === "system");
  assert.equal(systems.length, 2); // nota de procedência + nota única de degradação
  assert.match(systems[1].text, /não emitiu pensamento, plano, uso de tokens nem comandos/);
});

test("nenhuma fixture versionada carrega caminho pessoal, token ou segredo", () => {
  for (const name of ["turno-rico.jsonl", "turno-minimo.jsonl"]) {
    const raw = readRecording(fixture(name)).map((l) => JSON.stringify(l)).join("\n");
    assert.doesNotMatch(raw, /\/Users\/|\/home\/|henriquelima|sk-[A-Za-z0-9]|ghp_|AKIA/);
  }
});
