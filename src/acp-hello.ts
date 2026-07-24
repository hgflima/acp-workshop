#!/usr/bin/env node
import { spawn } from "node:child_process";
import { Writable, Readable } from "node:stream";
import { resolve } from "node:path";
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

const PROMPT = "quem é vc?";
const HANDSHAKE_TIMEOUT_MS = 30_000;

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`timeout de ${ms}ms em ${label} — o adapter não respondeu`)), ms).unref(),
    ),
  ]);
}

function renderUpdate(update: acp.SessionUpdate): void {
  if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
    process.stdout.write(update.content.text);
  } else if (update.sessionUpdate === "agent_thought_chunk" && update.content.type === "text") {
    process.stderr.write(`\x1b[2m${update.content.text}\x1b[0m`);
  }
}

async function main() {
  const key = process.argv[2];
  const agent = key ? AGENTS[key] : undefined;
  if (!agent) {
    console.error(`uso: tsx src/acp-hello.ts <claude|codex|opencode>`);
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

  try {
    console.log(`🚀 spawn: ${agent.command} ${agent.args.join(" ")}\n`);

    const res = await acp
      .client({ name: "acp-hello" })
      .onRequest(acp.methods.client.session.requestPermission, (ctx) => {
        const options = ctx.params.options;
        const chosen =
          options.find((o) => o.kind === "allow_once" || o.kind === "allow_always") ?? options[0];
        return { outcome: { outcome: "selected", optionId: chosen.optionId } };
      })
      .onRequest(acp.methods.client.fs.readTextFile, () => ({ content: "" }))
      .onRequest(acp.methods.client.fs.writeTextFile, () => ({}))
      .connectWith(stream, async (ctx) => {
        const init = await withTimeout(
          ctx.request(acp.methods.agent.initialize, {
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
            clientInfo: { name: "acp-hello", title: "ACP Hello", version: "1.0.0" },
          }),
          HANDSHAKE_TIMEOUT_MS,
          "initialize",
        );
        console.log(`✅ conectado (protocolo v${init.protocolVersion}) — agente: ${init.agentInfo?.name ?? key}`);

        if (init.authMethods && init.authMethods.length > 0) {
          const ids = init.authMethods.map((m) => m.id).filter(Boolean) as string[];
          console.log(`🔑 métodos de auth oferecidos: ${ids.join(", ")}`);

          let authed = false;
          let lastErr: unknown;
          for (const methodId of ids) {
            try {
              await withTimeout(
                ctx.request(acp.methods.agent.authenticate, { methodId }),
                HANDSHAKE_TIMEOUT_MS,
                "authenticate",
              );
              console.log(`✅ autenticado via "${methodId}"`);
              authed = true;
              break;
            } catch (err) {
              lastErr = err;
            }
          }

          if (!authed) {
            console.error(`\n🔒 nenhum método de auth funcionou.`);
            console.error(`   → ${agent.install}`);
            if (lastErr) console.error(`   detalhe: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
            process.exitCode = 2;
            throw new Error("autenticação falhou");
          }
        }

        console.log(`💬 pergunta: ${PROMPT}\n`);

        return ctx.buildSession(resolve(process.cwd())).withSession(async (session) => {
          session.prompt(PROMPT);
          for (;;) {
            const message = await session.nextUpdate();
            if (message.kind === "stop") return message.response;
            renderUpdate(message.update);
          }
        });
      });

    console.log(`\n\n🏁 fim do turno — stopReason: ${res.stopReason}`);
  } catch (err) {
    console.error(`\n[erro] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = process.exitCode ?? 1;
  } finally {
    child.kill();
    process.exit(process.exitCode ?? 0);
  }
}

main();
