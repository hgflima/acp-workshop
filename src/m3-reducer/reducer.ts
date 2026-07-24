import type {
  AvailableCommand,
  PlanEntry,
  SessionUpdate,
  ToolCall,
  ToolCallLocation,
  ToolCallStatus,
  ToolCallUpdate,
  ToolKind,
} from "@agentclientprotocol/sdk";

export type ToolCallView = {
  toolCallId: string;
  title: string;
  kind: ToolKind | null;
  status: ToolCallStatus;
  locations: ToolCallLocation[];
};

export type TokenUsage = {
  used: number;
  size: number;
};

export type SessionState = {
  agentMessage: string;
  agentThought: string;
  toolCalls: ToolCallView[];
  plan: PlanEntry[];
  currentModeId: string | null;
  availableCommands: AvailableCommand[];
  usage: TokenUsage | null;
};

export function emptySessionState(): SessionState {
  return {
    agentMessage: "",
    agentThought: "",
    toolCalls: [],
    plan: [],
    currentModeId: null,
    availableCommands: [],
    usage: null,
  };
}

export function reduceSessionUpdate(state: SessionState, update: SessionUpdate): SessionState {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      return update.content.type === "text"
        ? { ...state, agentMessage: state.agentMessage + update.content.text }
        : state;
    case "agent_thought_chunk":
      return update.content.type === "text"
        ? { ...state, agentThought: state.agentThought + update.content.text }
        : state;
    case "tool_call":
      return { ...state, toolCalls: startToolCall(state.toolCalls, update) };
    case "tool_call_update":
      return { ...state, toolCalls: applyToolCallUpdate(state.toolCalls, update) };
    case "plan":
      return { ...state, plan: update.entries };
    case "current_mode_update":
      return { ...state, currentModeId: update.currentModeId };
    case "available_commands_update":
      return { ...state, availableCommands: update.availableCommands };
    case "usage_update":
      return { ...state, usage: { used: update.used, size: update.size } };
    default:
      return state;
  }
}

function startToolCall(timeline: ToolCallView[], call: ToolCall): ToolCallView[] {
  const started: ToolCallView = {
    toolCallId: call.toolCallId,
    title: call.title,
    kind: call.kind ?? null,
    status: call.status ?? "pending",
    locations: call.locations ?? [],
  };
  const alreadyKnown = timeline.some((entry) => entry.toolCallId === started.toolCallId);
  if (!alreadyKnown) return [...timeline, started];
  return timeline.map((entry) => (entry.toolCallId === started.toolCallId ? started : entry));
}

function applyToolCallUpdate(timeline: ToolCallView[], update: ToolCallUpdate): ToolCallView[] {
  const known = timeline.find((entry) => entry.toolCallId === update.toolCallId);
  const base: ToolCallView = known ?? {
    toolCallId: update.toolCallId,
    title: "tool call sem anúncio prévio",
    kind: null,
    status: "pending",
    locations: [],
  };
  const merged: ToolCallView = {
    toolCallId: base.toolCallId,
    title: update.title ?? base.title,
    kind: update.kind ?? base.kind,
    status: update.status ?? base.status,
    locations: mergeLocations(base.locations, update.locations),
  };
  if (!known) return [...timeline, merged];
  return timeline.map((entry) => (entry.toolCallId === merged.toolCallId ? merged : entry));
}

function mergeLocations(
  known: ToolCallLocation[],
  incoming: ToolCallLocation[] | null | undefined,
): ToolCallLocation[] {
  if (!incoming) return known;
  const merged = [...known];
  for (const location of incoming) {
    const duplicated = merged.some(
      (entry) => entry.path === location.path && (entry.line ?? null) === (location.line ?? null),
    );
    if (!duplicated) merged.push(location);
  }
  return merged;
}
