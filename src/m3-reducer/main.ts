import { spawn } from "node:child_process";
import { Writable, Readable } from "node:stream";
import { resolve } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { emptySessionState, reduceSessionUpdate, type SessionState } from "./reducer";
import { printTurnReport, renderLiveDelta } from "./render";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

type AgentLauncher = { command: string; args: string[]; install: string };

const AGENTS: Record<string, AgentLauncher> = {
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

const PROMPT =
  "Explore este projeto: liste os arquivos de src/, leia o package.json e resuma em poucas linhas o que o projeto faz e como executá-lo.";
const HANDSHAKE_TIMEOUT_MS = 30_000;
const DEFAULT_TURN_TIMEOUT_MS = 120_000;

type TurnResult = { state: SessionState; stopReason: acp.StopReason };

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`timeout de ${ms}ms em ${label} — o adapter não respondeu`)), ms).unref(),
    ),
  ]);
}

function parseTurnTimeoutMs(raw: string | undefined): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TURN_TIMEOUT_MS;
}

async function authenticateIfRequired(
  ctx: acp.ClientContext,
  init: acp.InitializeResponse,
  agent: AgentLauncher,
): Promise<void> {
  const authMethods = init.authMethods ?? [];
  if (authMethods.length === 0) return;
  console.log(`🔑 métodos de auth oferecidos: ${authMethods.map((method) => method.id).join(", ")}`);
  let lastError: unknown;
  for (const method of authMethods) {
    try {
      await withTimeout(
        ctx.request(acp.methods.agent.authenticate, { methodId: method.id }),
        HANDSHAKE_TIMEOUT_MS,
        "authenticate",
      );
      console.log(`✅ autenticado via "${method.id}"`);
      return;
    } catch (error) {
      lastError = error;
    }
  }
  console.error(`🔒 nenhum método de auth funcionou — ${agent.install}`);
  if (lastError) console.error(`   detalhe: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
  throw new Error("autenticação falhou");
}

async function sendCancellation(ctx: acp.ClientContext, sessionId: acp.SessionId): Promise<void> {
  console.log("\n⏱️ tempo do turno esgotado — enviando session/cancel e aguardando o stop chegar pelo stream");
  try {
    await ctx.notify(acp.methods.agent.session.cancel, { sessionId });
  } catch (error) {
    console.error(`   falha ao notificar session/cancel: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function runPromptTurn(
  ctx: acp.ClientContext,
  session: acp.ActiveSession,
  turnTimeoutMs: number,
  showRawStream: boolean,
): Promise<TurnResult> {
  let state = emptySessionState();
  session.prompt(PROMPT);
  const cancelTimer = setTimeout(() => {
    sendCancellation(ctx, session.sessionId);
  }, turnTimeoutMs);
  cancelTimer.unref();
  try {
    for (;;) {
      const message = await session.nextUpdate();
      if (message.kind === "stop") return { state, stopReason: message.stopReason };
      if (showRawStream) process.stderr.write(`\x1b[2m← ${JSON.stringify(message.update)}\x1b[0m\n`);
      const next = reduceSessionUpdate(state, message.update);
      renderLiveDelta(state, next);
      state = next;
    }
  } finally {
    clearTimeout(cancelTimer);
  }
}

async function main() {
  const key = process.argv[2];
  const agent = key ? AGENTS[key] : undefined;
  if (!agent) {
    console.error("uso: tsx src/m3-reducer/main.ts <claude|codex|opencode> [turnTimeoutMs] [--raw]");
    process.exit(1);
  }
  const turnTimeoutMs = parseTurnTimeoutMs(process.argv[3]);
  const showRawStream = process.argv.includes("--raw");

  const child = spawn(agent.command, agent.args, { stdio: ["pipe", "pipe", "inherit"] });
  child.on("error", (err) => {
    console.error(`\n[erro] não consegui subir "${agent.command}": ${err.message}`);
    console.error(`       → ${agent.install}`);
    process.exit(1);
  });

  const input = Writable.toWeb(child.stdin!);
  const output = Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>;
  const stream = acp.ndJsonStream(input, output);

  try {
    console.log(`🚀 spawn: ${agent.command} ${agent.args.join(" ")}\n`);

    const turn = await acp
      .client({ name: "m3-reducer" })
      .onRequest(acp.methods.client.session.requestPermission, (ctx) => {
        const options = ctx.params.options;
        const chosen =
          options.find((option) => option.kind === "allow_once" || option.kind === "allow_always") ?? options[0];
        return { outcome: { outcome: "selected", optionId: chosen.optionId } };
      })
      .onRequest(acp.methods.client.fs.readTextFile, () => ({ content: "" }))
      .onRequest(acp.methods.client.fs.writeTextFile, () => ({}))
      .connectWith(stream, async (ctx) => {
        const init = await withTimeout(
          ctx.request(acp.methods.agent.initialize, {
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
            clientInfo: { name: "m3-reducer", title: "M3 Session Reducer", version: "1.0.0" },
          }),
          HANDSHAKE_TIMEOUT_MS,
          "initialize",
        );
        console.log(`✅ conectado (protocolo v${init.protocolVersion}) — agente: ${init.agentInfo?.name ?? key}`);

        await authenticateIfRequired(ctx, init, agent);

        console.log(`💬 prompt: ${PROMPT}`);
        console.log(`⏱️ timeout do turno: ${turnTimeoutMs}ms\n`);

        return ctx
          .buildSession(resolve(process.cwd()))
          .withSession((session) => runPromptTurn(ctx, session, turnTimeoutMs, showRawStream));
      });

    printTurnReport(turn.state, turn.stopReason);
  } catch (err) {
    console.error(`\n[erro] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = process.exitCode ?? 1;
  } finally {
    child.kill();
    process.exit(process.exitCode ?? 0);
  }
}

main();
