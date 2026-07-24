export type AgentSpec = { command: string; args: string[]; install: string };

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

export const AGENTS: Record<string, AgentSpec> = {
  claude: {
    command: npx,
    args: ["-y", "@agentclientprotocol/claude-agent-acp"],
    install: "npx -y @agentclientprotocol/claude-agent-acp  (e ANTHROPIC_API_KEY ou `claude` logado)",
  },
  codex: {
    command: npx,
    args: ["-y", "@agentclientprotocol/codex-acp"],
    install: "npx -y @agentclientprotocol/codex-acp  (e `codex` autenticado / OPENAI_API_KEY)",
  },
  opencode: {
    command: "opencode",
    args: ["acp"],
    install: "instale o opencode (https://opencode.ai) e rode `opencode auth`",
  },
};

export function selectAgent(argv: string[]): { key: string; spec: AgentSpec } {
  const key = argv[2];
  const spec = key ? AGENTS[key] : undefined;
  if (!key || !spec) {
    console.error(`uso: tsx src/m2-handshake/main.ts <${Object.keys(AGENTS).join("|")}>`);
    process.exit(1);
  }
  return { key, spec };
}
