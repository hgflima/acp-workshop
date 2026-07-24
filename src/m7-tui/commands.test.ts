import assert from "node:assert/strict";
import test from "node:test";
import type * as acp from "@agentclientprotocol/sdk";
import { completionFor, filterCommands, LOCAL_COMMANDS, paletteTerm } from "./commands";
import type { CommandSuggestion } from "./commands";

const agentCommand = (name: string, description = "cmd do agente", hint?: string): acp.AvailableCommand =>
  hint === undefined ? { name, description } : { name, description, input: { hint } };
const commandNames = (suggestions: CommandSuggestion[]): string[] =>
  suggestions.map((suggestion) => suggestion.name);
const findByName = (suggestions: CommandSuggestion[], name: string): CommandSuggestion =>
  suggestions.find((suggestion) => suggestion.name === name)!;

test("ranqueia prefixo exato > prefixo case-insensitive > substring", () => {
  // Nenhum comando local casa "ab", então a ordem é ditada só pelos comandos do agente.
  const ranked = filterCommands("ab", [agentCommand("zab"), agentCommand("ABX"), agentCommand("abc")]);
  assert.deepEqual(commandNames(ranked), ["abc", "ABX", "zab"]);
});

test("empate de ranking é resolvido alfabeticamente", () => {
  const tied = filterCommands("ax", [agentCommand("axolotl"), agentCommand("axe")]);
  assert.deepEqual(commandNames(tied), ["axe", "axolotl"]);
});

test("comandos locais e do agente coexistem e são distinguíveis pela origem", () => {
  const suggestions = filterCommands("re", [agentCommand("review")]);
  assert.deepEqual(commandNames(suggestions), ["review"]);
  assert.equal(findByName(suggestions, "review").origin, "agente");
  const localOnly = filterCommands("cl", []);
  assert.equal(findByName(localOnly, "clear").origin, "local");
});

test("em colisão de nome o comando local vence o do agente", () => {
  const suggestions = filterCommands("mode", [agentCommand("mode", "descrição do agente")]);
  assert.deepEqual(commandNames(suggestions), ["mode"]);
  const mode = findByName(suggestions, "mode");
  assert.equal(mode.origin, "local");
  assert.notEqual(mode.description, "descrição do agente");
});

test("agente sem comandos anunciados devolve só os locais", () => {
  const suggestions = filterCommands("", []);
  assert.equal(suggestions.length, LOCAL_COMMANDS.length);
  assert.ok(suggestions.every((s) => s.origin === "local"));
});

test("expõe o input.hint do agente e o hint próprio dos locais que aceitam argumento", () => {
  const suggestions = filterCommands("", [agentCommand("plan", "planeja", "objetivo")]);
  assert.equal(findByName(suggestions, "plan").hint, "objetivo");
  assert.equal(findByName(suggestions, "agent").hint, "<nome>");
  assert.equal(findByName(suggestions, "cancel").hint, null);
});

test("`/` sozinho abre com a lista completa em ordem alfabética", () => {
  const suggestions = filterCommands("", [agentCommand("zebra"), agentCommand("alpha")]);
  assert.equal(suggestions.length, LOCAL_COMMANDS.length + 2);
  const sorted = [...commandNames(suggestions)].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(commandNames(suggestions), sorted);
});

test("substring que não casa nada é descartada", () => {
  assert.deepEqual(filterCommands("zzz", [agentCommand("plan")]), []);
});

test("paletteTerm extrai o termo do input só quando ele começa com `/` e ainda não tem argumento", () => {
  assert.equal(paletteTerm("/pl"), "pl");
  assert.equal(paletteTerm("/"), "");
  assert.equal(paletteTerm("oi"), null);
  assert.equal(paletteTerm("/plan objetivo"), null); // argumento em digitação: comando já completo
});

test("completionFor devolve o nome com espaço quando há hint e sem espaço quando não há", () => {
  assert.equal(completionFor({ name: "agent", description: "", hint: "<nome>", origin: "local" }), "/agent ");
  assert.equal(completionFor({ name: "clear", description: "", hint: null, origin: "local" }), "/clear");
});
