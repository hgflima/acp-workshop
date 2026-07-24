import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const TASKS_DATABASE_PATH = resolve(here, "tasks.json");

const SERVER_INFO = { name: "app-tasks", version: "1.0.0" };

const LIST_TASKS_TOOL = {
  name: "list_tasks",
  description:
    "Consulta o banco de tarefas da aplicação e retorna as tarefas em JSON. Aceita filtro opcional por status.",
  inputSchema: {
    type: "object",
    properties: {
      status: {
        type: "string",
        enum: ["todo", "doing", "done"],
        description: "Filtra as tarefas por status.",
      },
    },
  },
};

type Task = { id: string; title: string; status: string; owner: string };

function loadTasks(): Task[] {
  return JSON.parse(readFileSync(TASKS_DATABASE_PATH, "utf8")) as Task[];
}

function listTasks(args: { status?: string }): Task[] {
  const tasks = loadTasks();
  return args.status ? tasks.filter((task) => task.status === args.status) : tasks;
}

type JsonRpcId = number | string;

function reply(id: JsonRpcId, result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function replyError(id: JsonRpcId, code: number, message: string): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

function handleInitialize(params: Record<string, unknown>): unknown {
  const requestedVersion = params.protocolVersion;
  return {
    protocolVersion: typeof requestedVersion === "string" ? requestedVersion : "2025-06-18",
    capabilities: { tools: {} },
    serverInfo: SERVER_INFO,
  };
}

function handleToolsCall(params: Record<string, unknown>): unknown {
  if (params.name !== LIST_TASKS_TOOL.name) {
    throw new Error(`ferramenta desconhecida: ${String(params.name)}`);
  }
  const args = (params.arguments ?? {}) as { status?: string };
  return {
    content: [{ type: "text", text: JSON.stringify(listTasks(args), null, 2) }],
    isError: false,
  };
}

function dispatch(id: JsonRpcId, method: string, params: Record<string, unknown>): void {
  if (method === "initialize") return reply(id, handleInitialize(params));
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: [LIST_TASKS_TOOL] });
  if (method === "tools/call") {
    try {
      return reply(id, handleToolsCall(params));
    } catch (err) {
      return replyError(id, -32602, err instanceof Error ? err.message : String(err));
    }
  }
  replyError(id, -32601, `método não suportado: ${method}`);
}

const stdin = createInterface({ input: process.stdin });

stdin.on("line", (line) => {
  if (line.trim() === "") return;
  let message: { id?: JsonRpcId | null; method?: string; params?: Record<string, unknown> };
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (typeof message.method !== "string") return;
  if (message.id === undefined || message.id === null) return;
  dispatch(message.id, message.method, message.params ?? {});
});

console.error(`🔌 MCP server ${SERVER_INFO.name} pronto (stdio) — tool: ${LIST_TASKS_TOOL.name}`);
