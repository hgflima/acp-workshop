import { Box, Text } from "ink";
import type { CommandSuggestion } from "../commands";

type Props = {
  suggestions: CommandSuggestion[];
  selected: number;
};

const ORIGIN_COLOR: Record<CommandSuggestion["origin"], "cyan" | "magenta"> = {
  local: "cyan",
  agente: "magenta",
};

export function CommandPalette({ suggestions, selected }: Props) {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      {suggestions.map((suggestion, index) => (
        <CommandRow
          key={`${suggestion.origin}:${suggestion.name}`}
          suggestion={suggestion}
          active={index === selected}
        />
      ))}
    </Box>
  );
}

function CommandRow({ suggestion, active }: { suggestion: CommandSuggestion; active: boolean }) {
  return (
    <Box>
      <Text color="cyan">{active ? "❯ " : "  "}</Text>
      <Text bold={active} color={active ? "cyan" : undefined}>{`/${suggestion.name}`}</Text>
      {suggestion.hint && <Text dimColor>{` ${suggestion.hint}`}</Text>}
      <Text color={ORIGIN_COLOR[suggestion.origin]}>{`  [${suggestion.origin}]`}</Text>
      <Text dimColor>{`  ${suggestion.description}`}</Text>
    </Box>
  );
}
