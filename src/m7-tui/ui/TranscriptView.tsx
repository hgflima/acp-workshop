import { Box, Static, Text } from "ink";
import type { PlanEntry, ToolCallStatus, ToolKind } from "@agentclientprotocol/sdk";
import { splitClosedAndLive } from "../transcript";
import type { TranscriptItem } from "../types";
import { useSpinner } from "./useSpinner";

// Vocabulário visual do RF4 — um ícone por ToolKind.
const TOOL_KIND_ICON: Record<ToolKind, string> = {
  read: "📖", edit: "✏️", execute: "⚡", search: "🔍", fetch: "🌐",
  think: "🧠", delete: "🗑️", move: "📦", switch_mode: "🔀", other: "🔧",
};
const TOOL_STATUS_DISPLAY: Record<ToolCallStatus, { icon: string; color: string }> = {
  pending: { icon: "…", color: "gray" },
  in_progress: { icon: "", color: "cyan" },
  completed: { icon: "✔", color: "green" },
  failed: { icon: "✖", color: "red" },
};
const PLAN_STATUS_ICON: Record<PlanEntry["status"], string> = {
  pending: "○", in_progress: "◐", completed: "●",
};

// DD4: itens fechados vão para <Static> (imutável, sem flicker); os vivos redesenham a cada frame.
export function TranscriptView({ items }: { items: TranscriptItem[] }) {
  const [closed, live] = splitClosedAndLive(items);
  return (
    <>
      <Static items={closed}>{(item) => <TranscriptRow key={item.id} item={item} />}</Static>
      <Box flexDirection="column">
        {live.map((item) => <TranscriptRow key={item.id} item={item} />)}
      </Box>
    </>
  );
}

function TranscriptRow({ item }: { item: TranscriptItem }) {
  switch (item.kind) {
    case "user":
      return <Text bold color="cyan">{`❯ ${item.text}`}</Text>;
    case "message":
      return <Text>{`🤖 ${item.text}`}</Text>;
    case "thought":
      return <ThoughtRow item={item} />;
    case "tool":
      return <ToolRow item={item} />;
    case "plan":
      return <PlanRow item={item} />;
    case "system":
      return <Text dimColor>{item.text}</Text>;
  }
}

// Vivo streama expandido; ao fechar colapsa para linha-resumo com contador (RF3/DD4).
function ThoughtRow({ item }: { item: Extract<TranscriptItem, { kind: "thought" }> }) {
  if (item.open) return <Text dimColor italic>{`💭 ${item.text}`}</Text>;
  const lines = item.text.split("\n").length;
  return <Text dimColor italic>{`💭 pensou ${lines} ${lines === 1 ? "linha" : "linhas"}`}</Text>;
}

function ToolRow({ item }: { item: Extract<TranscriptItem, { kind: "tool" }> }) {
  const frame = useSpinner(item.status === "in_progress");
  const statusDisplay = TOOL_STATUS_DISPLAY[item.status];
  const icon = item.status === "in_progress" ? frame : statusDisplay.icon;
  return (
    <Box
      borderStyle="round"
      borderColor={statusDisplay.color}
      paddingX={1}
      flexDirection="column"
      alignSelf="flex-start"
    >
      <Text>{`${icon} ${TOOL_KIND_ICON[item.tool ?? "other"]} ${item.title}`}</Text>
      {item.locations.length > 0 && (
        <Text dimColor>{item.locations.map((location) => location.path).join(", ")}</Text>
      )}
    </Box>
  );
}

function PlanRow({ item }: { item: Extract<TranscriptItem, { kind: "plan" }> }) {
  const done = item.entries.filter((entry) => entry.status === "completed").length;
  return (
    <Box flexDirection="column">
      <Text bold>{`📋 plano ${done}/${item.entries.length}`}</Text>
      {item.entries.map((entry, index) => (
        <Text key={index} dimColor={entry.status === "completed"}>
          {`  ${PLAN_STATUS_ICON[entry.status]} ${entry.content}`}
        </Text>
      ))}
    </Box>
  );
}
