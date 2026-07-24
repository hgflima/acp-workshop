import type * as acp from "@agentclientprotocol/sdk";

export type Outcome = acp.RequestPermissionOutcome;

// ── Canal único: ClientEvent (DD2) ──────────────────────────────────────────
// Permissões carregam a resposta para manter agente real e replay intercambiáveis.
export type ClientEvent =
  | { kind: "update"; update: acp.SessionUpdate }
  | { kind: "stop"; stopReason: acp.StopReason }
  | {
      kind: "permission";
      id: string;
      params: acp.RequestPermissionRequest;
      respond: (outcome: Outcome) => void;
    }
  | { kind: "note"; text: string }
  | { kind: "stderr"; line: string }
  | { kind: "fatal"; message: string };

// ── SourceInfo: o que foi ANUNCIADO no handshake (DD10) ──────────────────────
// Eventos observados ficam em ObservedKinds.
export type SourceInfo = {
  agent: string;
  protocolVersion: acp.ProtocolVersion;
  agentInfo: acp.Implementation | null;
  capabilities: acp.AgentCapabilities;
  modes: acp.SessionModeState | null;
};

// ── SessionSource: o contrato que agente real e replay implementam (DD2) ─────
export type SessionSource = {
  subscribe(callback: (event: ClientEvent) => void): () => void;
  prompt(text: string): void;
  cancel(): void;
  newSession(): Promise<void>;
  setMode(modeId: string): Promise<void>;
  close(): Promise<void>;
  readonly info: SourceInfo;
};

export type PolicyName = "perguntar" | "permissiva" | "restritiva";

// ── View-model puro: TranscriptState (Code Style do spec) ────────────────────
export type TurnPhase =
  | "ocioso"
  | "pensando"
  | "executando"
  | "aguardando"
  | "cancelando";

export type TokenUsage = { used: number; size: number; cost: acp.Cost | null };

export type ObservedKinds = {
  thought: boolean;
  plan: boolean;
  usage: boolean;
  commands: boolean;
};

type StreamingItem<Kind extends "message" | "thought"> = {
  kind: Kind;
  id: string;
  messageId: string | null;
  text: string;
  open: boolean;
};

export type TranscriptItem =
  | { kind: "user"; id: string; text: string }
  | StreamingItem<"message">
  | StreamingItem<"thought">
  | {
      kind: "tool";
      id: string;
      title: string;
      tool: acp.ToolKind | null;
      status: acp.ToolCallStatus;
      locations: acp.ToolCallLocation[];
    }
  | { kind: "plan"; id: string; entries: acp.PlanEntry[] }
  | { kind: "system"; id: string; text: string };

export type TranscriptState = {
  items: TranscriptItem[];
  turn: TurnPhase;
  usage: TokenUsage | null;
  availableCommands: acp.AvailableCommand[];
  currentModeId: string | null;
  observed: ObservedKinds;
  // Trava da nota única de degradação (DD10): só o primeiro `stop` avalia o que faltou.
  degradationNoted: boolean;
};
