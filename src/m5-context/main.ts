import { spawn } from "node:child_process";
import { Writable, Readable } from "node:stream";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as acp from "@agentclientprotocol/sdk";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

const AGENTS: Record<string, { command: string; args: string[]; install: string }> = {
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

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

const TASKS_TOOL_SERVER: acp.McpServer = {
  name: "app-tasks",
  command: process.execPath,
  args: [resolve(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"), resolve(here, "tools-server.ts")],
  env: [],
};

const INSTRUCTION =
  "Use a ferramenta list_tasks do MCP server app-tasks para consultar o banco de tarefas da aplicação. " +
  "Cruze as tarefas com a meta da sprint descrita no contexto anexado e escreva um resumo curto do andamento, " +
  "destacando riscos para o go-live.";

const SPRINT_CONTEXT_URI = "app://sprint/contexto.md";

const SPRINT_CONTEXT =
  "# Meta da sprint\n\n" +
  "Colocar o checkout em produção até sexta-feira.\n" +
  "TASK-104 e TASK-105 são bloqueadores do go-live.\n" +
  "Tarefas com status todo ainda não foram iniciadas.\n";

const HANDSHAKE_TIMEOUT_MS = 30_000;

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`timeout de ${ms}ms em ${label} — o adapter não respondeu`)), ms).unref(),
    ),
  ]);
}

function buildPromptBlocks(agentAcceptsEmbeddedContext: boolean): acp.ContentBlock[] {
  const instruction: acp.ContentBlock = { type: "text", text: INSTRUCTION };
  if (agentAcceptsEmbeddedContext) {
    return [
      instruction,
      {
        type: "resource",
        resource: { uri: SPRINT_CONTEXT_URI, mimeType: "text/markdown", text: SPRINT_CONTEXT },
      },
    ];
  }
  return [instruction, { type: "text", text: `Contexto anexado (fallback em texto):\n\n${SPRINT_CONTEXT}` }];
}

type TrackedToolCall = { title: string; status: string; lastInput: string };

function reduceToolCalls(toolCalls: Map<string, TrackedToolCall>, update: acp.SessionUpdate): void {
  if (update.sessionUpdate === "tool_call") {
    const tracked: TrackedToolCall = {
      title: update.title,
      status: update.status ?? "pending",
      lastInput: JSON.stringify(update.rawInput ?? null),
    };
    toolCalls.set(update.toolCallId, tracked);
    console.log(`\n🔧 tool_call ${update.toolCallId}: ${tracked.title} [${tracked.status}]`);
    return;
  }
  if (update.sessionUpdate === "tool_call_update") {
    const tracked = toolCalls.get(update.toolCallId);
    if (!tracked) return;
    tracked.title = update.title ?? tracked.title;
    tracked.status = update.status ?? tracked.status;
    tracked.lastInput = update.rawInput === undefined ? tracked.lastInput : JSON.stringify(update.rawInput);
    console.log(`\n🔄 tool_call_update ${update.toolCallId}: ${tracked.title} [${tracked.status}]`);
  }
}

function renderUpdate(update: acp.SessionUpdate): void {
  if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
    process.stdout.write(update.content.text);
  } else if (update.sessionUpdate === "agent_thought_chunk" && update.content.type === "text") {
    process.stderr.write(`\x1b[2m${update.content.text}\x1b[0m`);
  }
}

function findTasksToolCall(toolCalls: Map<string, TrackedToolCall>): [string, TrackedToolCall] | undefined {
  for (const [id, call] of toolCalls) {
    const evidence = `${call.title} ${call.lastInput}`;
    if (evidence.includes("list_tasks") || evidence.includes("app-tasks")) return [id, call];
  }
  return undefined;
}

function reportTriangle(toolCalls: Map<string, TrackedToolCall>): void {
  console.log(`📊 tool calls observados no turno: ${toolCalls.size}`);
  for (const [id, call] of toolCalls) {
    console.log(`   • ${id}: ${call.title} [${call.status}]`);
  }
  const tasksCall = findTasksToolCall(toolCalls);
  if (tasksCall) {
    const [id, call] = tasksCall;
    console.log(`\n✅ triângulo fechado: aplicação → agente → list_tasks (${id}, status: ${call.status})`);
  } else {
    console.log(`\n⚠️ nenhum tool_call referenciando list_tasks/app-tasks — o agente respondeu sem consultar a ferramenta`);
  }
}

async function authenticateIfNeeded(ctx: acp.ClientContext, init: acp.InitializeResponse, installHint: string): Promise<void> {
  if (!init.authMethods || init.authMethods.length === 0) return;
  const ids = init.authMethods.map((method) => method.id);
  console.log(`🔑 métodos de auth oferecidos: ${ids.join(", ")}`);

  let lastErr: unknown;
  for (const methodId of ids) {
    try {
      await withTimeout(ctx.request(acp.methods.agent.authenticate, { methodId }), HANDSHAKE_TIMEOUT_MS, "authenticate");
      console.log(`✅ autenticado via "${methodId}"`);
      return;
    } catch (err) {
      lastErr = err;
    }
  }

  console.error(`\n🔒 nenhum método de auth funcionou.`);
  console.error(`   → ${installHint}`);
  if (lastErr) console.error(`   detalhe: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
  process.exitCode = 2;
  throw new Error("autenticação falhou");
}

async function main() {
  const key = process.argv[2];
  const flag = process.argv[3];
  const agent = key ? AGENTS[key] : undefined;
  const forceTextFallback = flag === "sem-embedded";
  if (!agent || (flag !== undefined && !forceTextFallback)) {
    console.error(`uso: tsx src/m5-context/main.ts <claude|codex|opencode> [sem-embedded]`);
    console.error(`     "sem-embedded" força o fallback de contexto em texto, mesmo que o agente suporte embeddedContext`);
    process.exit(1);
  }

  const child = spawn(agent.command, agent.args, { stdio: ["pipe", "pipe", "inherit"] });
  child.on("error", (err) => {
    console.error(`\n[erro] não consegui subir "${agent.command}": ${err.message}`);
    console.error(`       → ${agent.install}`);
    process.exit(1);
  });

  const input = Writable.toWeb(child.stdin!);
  const output = Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>;
  const stream = acp.ndJsonStream(input, output);

  const toolCalls = new Map<string, TrackedToolCall>();

  try {
    console.log(`🚀 spawn: ${agent.command} ${agent.args.join(" ")}\n`);

    const res = await acp
      .client({ name: "m5-context" })
      .onRequest(acp.methods.client.session.requestPermission, (ctx) => {
        const options = ctx.params.options;
        const chosen =
          options.find((o) => o.kind === "allow_once" || o.kind === "allow_always") ?? options[0];
        console.log(`\n🔐 permissão para "${ctx.params.toolCall.title ?? ctx.params.toolCall.toolCallId}" → ${chosen.name}`);
        return { outcome: { outcome: "selected", optionId: chosen.optionId } };
      })
      .onRequest(acp.methods.client.fs.readTextFile, () => ({ content: "" }))
      .onRequest(acp.methods.client.fs.writeTextFile, () => ({}))
      .connectWith(stream, async (ctx) => {
        const init = await withTimeout(
          ctx.request(acp.methods.agent.initialize, {
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
            clientInfo: { name: "m5-context", title: "ACP M5 — Contexto e Ferramentas", version: "1.0.0" },
          }),
          HANDSHAKE_TIMEOUT_MS,
          "initialize",
        );
        console.log(`✅ conectado (protocolo v${init.protocolVersion}) — agente: ${init.agentInfo?.name ?? key}`);

        await authenticateIfNeeded(ctx, init, agent.install);

        const agentAcceptsEmbeddedContext =
          !forceTextFallback && init.agentCapabilities?.promptCapabilities?.embeddedContext === true;
        if (agentAcceptsEmbeddedContext) {
          console.log(`📎 promptCapabilities.embeddedContext: true — contexto vai como content block "resource"`);
        } else if (forceTextFallback) {
          console.log(`📎 fallback forçado via "sem-embedded" — contexto vira bloco de texto`);
        } else {
          console.log(`📎 promptCapabilities.embeddedContext ausente — fallback: contexto vira bloco de texto`);
        }
        console.log(`🧰 MCP server entregue na session/new: ${TASKS_TOOL_SERVER.name} (stdio)\n`);

        return ctx
          .buildSession(resolve(process.cwd()))
          .withMcpServer(TASKS_TOOL_SERVER)
          .withSession(async (session) => {
            session.prompt(buildPromptBlocks(agentAcceptsEmbeddedContext));
            for (;;) {
              const message = await session.nextUpdate();
              if (message.kind === "stop") return message.response;
              renderUpdate(message.update);
              reduceToolCalls(toolCalls, message.update);
            }
          });
      });

    console.log(`\n\n🏁 fim do turno — stopReason: ${res.stopReason}\n`);
    reportTriangle(toolCalls);
  } catch (err) {
    console.error(`\n[erro] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = process.exitCode ?? 1;
  } finally {
    child.kill();
    process.exit(process.exitCode ?? 0);
  }
}

main();
