import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

export type AgentDefinition = { command: string; args: string[]; install: string };

export const AGENTS: Record<string, AgentDefinition> = {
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

export function chooseAgent(
  key: string | undefined,
  usage: string,
  fallback?: string,
): AgentDefinition & { key: string } {
  const chosen = key ?? fallback;
  const agent = chosen ? AGENTS[chosen] : undefined;
  if (!chosen || !agent) {
    console.error(usage);
    process.exit(1);
  }
  return { key: chosen, ...agent };
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`timeout de ${ms}ms em ${label} — o agente não respondeu`)), ms).unref(),
    ),
  ]);
}

export type JsonRpcMessage = {
  jsonrpc: "2.0";
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

type PendingRequest = { resolve: (result: unknown) => void; reject: (reason: Error) => void };

export type AgentProcessOptions = {
  logLine?: (arrow: "→" | "←", line: string) => void;
  onAgentMessage?: (message: JsonRpcMessage) => void;
};

export class AgentProcess {
  private readonly child: ChildProcess;
  private readonly options: AgentProcessOptions;
  private readonly pendingRequests = new Map<number | string, PendingRequest>();
  private nextRequestId = 1;

  constructor(agent: AgentDefinition, options: AgentProcessOptions = {}) {
    this.options = options;
    this.child = spawn(agent.command, agent.args, { stdio: ["pipe", "pipe", "inherit"] });
    this.child.on("error", (error) => {
      console.error(`não consegui iniciar "${agent.command}": ${error.message}`);
      console.error(`como preparar: ${agent.install}`);
      process.exit(1);
    });
    const lines = createInterface({ input: this.child.stdout! });
    lines.on("line", (line) => this.receiveLine(line));
  }

  request<Result = unknown>(method: string, params: unknown): Promise<Result> {
    const id = this.nextRequestId;
    this.nextRequestId += 1;
    const response = new Promise<Result>((resolve, reject) => {
      this.pendingRequests.set(id, { resolve: (result) => resolve(result as Result), reject });
    });
    this.sendLine(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    return response;
  }

  respond(id: number | string, result: unknown): void {
    this.sendLine(JSON.stringify({ jsonrpc: "2.0", id, result }));
  }

  respondWithError(id: number | string, code: number, message: string): void {
    this.sendLine(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }));
  }

  kill(): void {
    this.child.kill();
  }

  private sendLine(line: string): void {
    this.options.logLine?.("→", line);
    this.child.stdin!.write(`${line}\n`);
  }

  private receiveLine(line: string): void {
    this.options.logLine?.("←", line);
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(line) as JsonRpcMessage;
    } catch {
      return;
    }
    if (message.method !== undefined) {
      this.options.onAgentMessage?.(message);
      return;
    }
    if (message.id === undefined) return;
    const pending = this.pendingRequests.get(message.id);
    if (pending === undefined) return;
    this.pendingRequests.delete(message.id);
    if (message.error !== undefined) {
      pending.reject(new Error(`o agente respondeu com erro ${message.error.code}: ${message.error.message}`));
    } else {
      pending.resolve(message.result);
    }
  }
}
