import { readFileSync } from "node:fs";
import * as acp from "@agentclientprotocol/sdk";
import type { ClientEvent, Outcome, SessionSource, SourceInfo } from "./types";

// Um envelope por linha, com `dt` relativo em ms. `prompt` inicia um turno.
export type RecordedLine =
  | { dt: number; kind: "prompt"; text: string }
  | { dt: number; kind: "note"; text: string }
  | { dt: number; kind: "stderr"; line: string }
  | { dt: number; kind: "stop"; stopReason: acp.StopReason }
  | { dt: number; kind: "update"; update: acp.SessionUpdate }
  | { dt: number; kind: "permission"; params: acp.RequestPermissionRequest };

const STOP_REASONS: readonly string[] = ["end_turn", "max_tokens", "max_turn_requests", "refusal", "cancelled"];

export function parseRecordedLine(raw: string): RecordedLine {
  const record = asObject(parseJson(raw), "linha de replay");
  const dt = requireDt(record);
  switch (record.kind) {
    case "prompt": return { dt, kind: "prompt", text: requireString(record, "text") };
    case "note": return { dt, kind: "note", text: requireString(record, "text") };
    case "stderr": return { dt, kind: "stderr", line: requireString(record, "line") };
    case "stop": return { dt, kind: "stop", stopReason: requireStopReason(record) };
    case "update": return { dt, kind: "update", update: requireUpdate(record) };
    case "permission": return { dt, kind: "permission", params: requirePermission(record) };
    default: throw new Error(`kind de replay desconhecido: ${String(record.kind)}`);
  }
}
function parseJson(raw: string): unknown {
  try { return JSON.parse(raw); } catch { throw new Error(`linha de replay não é JSON válido: ${raw}`); }
}
function asObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`${label} precisa ser um objeto JSON`);
  return value as Record<string, unknown>;
}
function requireDt(record: Record<string, unknown>): number {
  const dt = record.dt;
  if (typeof dt !== "number" || dt < 0) throw new Error("campo `dt` precisa ser um número de ms ≥ 0");
  return dt;
}
function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`campo \`${key}\` precisa ser uma string`);
  return value;
}
function requireStopReason(record: Record<string, unknown>): acp.StopReason {
  const value = record.stopReason;
  if (typeof value !== "string" || !STOP_REASONS.includes(value))
    throw new Error(`campo \`stopReason\` inválido: ${String(value)}`);
  return value as acp.StopReason;
}
function requireUpdate(record: Record<string, unknown>): acp.SessionUpdate {
  const update = asObject(record.update, "campo `update`");
  if (typeof update.sessionUpdate !== "string") throw new Error("`update` precisa de `sessionUpdate`");
  return update as unknown as acp.SessionUpdate;
}
function requirePermission(record: Record<string, unknown>): acp.RequestPermissionRequest {
  const params = asObject(record.params, "campo `params`");
  if (!("toolCall" in params) || !Array.isArray(params.options))
    throw new Error("`params` de permissão precisa de `toolCall` e `options` (lista)");
  return params as unknown as acp.RequestPermissionRequest;
}

export function parseRecording(text: string): RecordedLine[] {
  return text.split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseRecordedLine);
}
export function readRecording(path: string): RecordedLine[] {
  return parseRecording(readFileSync(path, "utf8"));
}

// Envelope → ClientEvent. O `prompt` é só marcador de turno, então não vira item.
export function eventFromRecorded(line: RecordedLine, respond: (outcome: Outcome) => void, id: string): ClientEvent | null {
  switch (line.kind) {
    case "prompt": return null;
    case "note": return { kind: "note", text: line.text };
    case "stderr": return { kind: "stderr", line: line.line };
    case "stop": return { kind: "stop", stopReason: line.stopReason };
    case "update": return { kind: "update", update: line.update };
    case "permission": return { kind: "permission", id, params: line.params, respond };
  }
}

const MAX_RECORDED_DELAY_MS = 400; // pausa de rede gravada não arrasta a demo (DD6)

export type ReplayOptions = { speed?: number };
type Turn = { prompt: string; steps: RecordedLine[] };
export function createReplaySource(lines: RecordedLine[], options: ReplayOptions = {}): ReplaySource {
  return new ReplaySource(lines, options);
}

export class ReplaySource implements SessionSource {
  readonly info: SourceInfo = {
    agent: "replay",
    protocolVersion: acp.PROTOCOL_VERSION,
    agentInfo: { name: "replay", title: "Replay determinístico", version: "1.0.0" },
    capabilities: {},
    modes: null,
  };
  private readonly listeners = new Set<(event: ClientEvent) => void>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly preamble: RecordedLine[] = [];
  private readonly turns: Turn[] = [];
  private readonly speed: number;
  private preambleStarted = false;
  private turnIndex = 0;
  private permissionIndex = 0;

  constructor(lines: RecordedLine[], options: ReplayOptions) {
    this.speed = options.speed && options.speed > 0 ? options.speed : 1;
    for (const line of lines) {
      if (line.kind === "prompt") {
        this.turns.push({ prompt: line.text, steps: [] });
        continue;
      }
      (this.turns.at(-1)?.steps ?? this.preamble).push(line);
    }
  }

  // Próximo prompt gravado — o Composer o usa quando o usuário dá Enter vazio (RF10).
  get recordedPrompt(): string | null {
    return this.turns[this.turnIndex]?.prompt ?? null;
  }
  subscribe(callback: (event: ClientEvent) => void): () => void {
    this.listeners.add(callback);
    if (!this.preambleStarted) { this.preambleStarted = true; this.scheduleSteps(this.preamble); }
    return () => { this.listeners.delete(callback); };
  }
  prompt(_text: string): void {
    if (this.turnIndex >= this.turns.length)
      return this.emit({ kind: "note", text: "▓ fim do replay — os turnos gravados acabaram" });
    this.scheduleSteps(this.turns[this.turnIndex++].steps);
  }
  cancel(): void {
    this.clearTimers();
    this.emit({ kind: "stop", stopReason: "cancelled" });
  }
  async newSession(): Promise<void> {
    this.clearTimers();
    this.turnIndex = 0;
    this.scheduleSteps(this.preamble); // rebobina o roteiro (DD13)
  }
  async setMode(modeId: string): Promise<void> {
    this.emit({ kind: "update", update: { sessionUpdate: "current_mode_update", currentModeId: modeId } });
  }
  async close(): Promise<void> {
    this.clearTimers();
    this.listeners.clear();
  }
  // Para na permissão; a resposta agenda o restante do roteiro.
  private scheduleSteps(steps: RecordedLine[], startIndex = 0): void {
    let elapsed = 0;
    for (let index = startIndex; index < steps.length; index++) {
      const step = steps[index];
      elapsed += Math.min(step.dt, MAX_RECORDED_DELAY_MS) / this.speed;
      const timer = setTimeout(() => { this.timers.delete(timer); this.emitStep(steps, index); }, elapsed);
      this.timers.add(timer);
      if (step.kind === "permission") break;
    }
  }
  private emitStep(steps: RecordedLine[], index: number): void {
    const step = steps[index];
    let resumed = false;
    const respond: (outcome: Outcome) => void = () => {
      if (!resumed) { resumed = true; this.scheduleSteps(steps, index + 1); }
    };
    const id = step.kind === "permission" ? `replay-perm-${this.permissionIndex++}` : "";
    this.emit(eventFromRecorded(step, respond, id)!); // corpo/preâmbulo nunca têm `prompt`
  }
  private emit(event: ClientEvent): void {
    for (const listener of this.listeners) listener(event);
  }
  private clearTimers(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }
}
