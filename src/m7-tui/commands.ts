import type { AvailableCommand } from "@agentclientprotocol/sdk";

export type CommandOrigin = "local" | "agente";

export type CommandSuggestion = {
  name: string;
  description: string;
  hint: string | null;
  origin: CommandOrigin;
};

export const LOCAL_COMMANDS: readonly CommandSuggestion[] = [
  localCommand("agent", "troca o agente conectado", "<nome>"),
  localCommand("mode", "lista ou troca o modo de sessão", "<id>"),
  localCommand("cancel", "cancela o turno em voo"),
  localCommand("clear", "abre uma sessão nova e zera o contexto"),
  localCommand("logs", "alterna o painel de stderr do agente"),
  localCommand("thoughts", "define como os próximos pensamentos são exibidos", "on|off"),
  localCommand("help", "mostra os atalhos disponíveis"),
  localCommand("quit", "encerra a TUI sem deixar processo órfão"),
];
const LOCAL_COMMAND_NAMES = new Set(LOCAL_COMMANDS.map((command) => command.name));

export function paletteTerm(input: string): string | null {
  if (!input.startsWith("/")) return null;
  if (input.includes(" ")) return null;
  return input.slice(1);
}

export function completionFor(suggestion: CommandSuggestion): string {
  return suggestion.hint ? `/${suggestion.name} ` : `/${suggestion.name}`;
}

// Ranking do RF5: prefixo exato > prefixo case-insensitive > substring; empate alfabético.
const RANK_EXACT_PREFIX = 0;
const RANK_CI_PREFIX = 1;
const RANK_SUBSTRING = 2;
const RANK_ALL = 3; // termo vazio ("/" sozinho): tudo empata e cai no alfabético

export function filterCommands(term: string, availableCommands: readonly AvailableCommand[]): CommandSuggestion[] {
  const ranked: { suggestion: CommandSuggestion; rank: number }[] = [];
  for (const suggestion of mergeCommands(availableCommands)) {
    const rank = rankOf(suggestion.name, term);
    if (rank !== null) ranked.push({ suggestion, rank });
  }
  ranked.sort((left, right) =>
    left.rank - right.rank || left.suggestion.name.localeCompare(right.suggestion.name));
  return ranked.map(({ suggestion }) => suggestion);
}

function mergeCommands(availableCommands: readonly AvailableCommand[]): CommandSuggestion[] {
  const agentSuggestions = availableCommands
    .filter((command) => !LOCAL_COMMAND_NAMES.has(command.name))
    .map(toAgentSuggestion);
  return [...LOCAL_COMMANDS, ...agentSuggestions];
}

function localCommand(name: string, description: string, hint: string | null = null): CommandSuggestion {
  return { name, description, hint, origin: "local" };
}

function toAgentSuggestion(command: AvailableCommand): CommandSuggestion {
  return {
    name: command.name,
    description: command.description,
    hint: command.input?.hint ?? null,
    origin: "agente",
  };
}

function rankOf(name: string, term: string): number | null {
  if (term === "") return RANK_ALL;
  if (name.startsWith(term)) return RANK_EXACT_PREFIX;
  const lowerName = name.toLowerCase();
  const lowerTerm = term.toLowerCase();
  if (lowerName.startsWith(lowerTerm)) return RANK_CI_PREFIX;
  if (lowerName.includes(lowerTerm)) return RANK_SUBSTRING;
  return null;
}
