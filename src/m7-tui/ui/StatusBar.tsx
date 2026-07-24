import { Box, Text } from "ink";
import type { AgentCapabilities } from "@agentclientprotocol/sdk";
import type { SourceInfo, TokenUsage, TurnPhase } from "../types";

type Props = {
  info: SourceInfo;
  turn: TurnPhase;
  usage: TokenUsage | null;
  currentModeId: string | null;
};

// Estado do turno (RF9), com rótulo em pt-BR e cor de destaque.
const TURN_DISPLAY: Record<TurnPhase, { label: string; icon: string; color: "green" | "yellow" }> = {
  ocioso: { label: "ocioso", icon: "🟢", color: "green" },
  pensando: { label: "pensando", icon: "💭", color: "yellow" },
  executando: { label: "executando ferramenta", icon: "⚡", color: "yellow" },
  aguardando: { label: "aguardando permissão", icon: "🔐", color: "yellow" },
  cancelando: { label: "cancelando", icon: "🟡", color: "yellow" },
};

export function StatusBar({ info, turn, usage, currentModeId }: Props) {
  const turnDisplay = TURN_DISPLAY[turn];
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="gray" paddingX={1}>
      <Box>
        <Text bold color="cyan">{info.agent}</Text>
        <Text dimColor>{`  ·  ACP ${info.protocolVersion}`}</Text>
        {info.agentInfo && (
          <Text dimColor>{`  ·  ${info.agentInfo.name} ${info.agentInfo.version}`}</Text>
        )}
      </Box>
      <Box>
        <Text dimColor>{`capacidades: ${describeCapabilities(info.capabilities)}`}</Text>
        {currentModeId && (
          <Text dimColor>
            {"  ·  modo: "}
            <Text color="magenta">{currentModeId}</Text>
          </Text>
        )}
      </Box>
      <Box>
        <Text>{`${turnDisplay.icon} `}</Text>
        <Text color={turnDisplay.color}>{turnDisplay.label}</Text>
        {usage && <Text dimColor>{describeUsage(usage)}</Text>}
      </Box>
      <Text dimColor>Enter envia · / abre comandos · Esc cancela · Ctrl+C sai</Text>
    </Box>
  );
}

// DD10: o que foi ANUNCIADO no handshake vira fato exibido desde a conexão.
function describeCapabilities(capabilities: AgentCapabilities): string {
  const flags = [`loadSession ${capabilities.loadSession ? "✔" : "✖"}`];
  if (capabilities.promptCapabilities) flags.push("prompt");
  if (capabilities.mcpCapabilities) flags.push("mcp");
  return flags.join(" · ");
}

function describeUsage(usage: TokenUsage): string {
  const tokens = `  ·  ${usage.used}/${usage.size} tokens`;
  if (!usage.cost) return tokens;
  return `${tokens}  ·  ${usage.cost.amount} ${usage.cost.currency}`;
}
