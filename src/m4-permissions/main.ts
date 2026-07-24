import { spawn } from "node:child_process";
import { Writable, Readable } from "node:stream";
import { join, resolve } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { chooseOption, decide, permissivePolicy, restrictivePolicy } from "./policy";
import type { PermissionPolicy } from "./policy";
import { AuditedWorkspace } from "./workspace";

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

const SAMPLE_FILE_RELATIVE_PATH = ".m4-staging/demo/greeting.ts";

const SAMPLE_FILE_CONTENT = [
  "export function greetAttendee(name: string): void {",
  '  console.log("Bem-vindo à techtalk de ACP, " + name + "!");',
  "}",
  "",
  "export function greetSpeaker(name: string): void {",
  '  console.log("Bem-vindo à techtalk de ACP, " + name + "!");',
  "}",
  "",
].join("\n");

const PROMPT = [
  `Leia o arquivo ${SAMPLE_FILE_RELATIVE_PATH}, extraia a saudação duplicada para uma constante`,
  `e escreva o arquivo refatorado de volta em ${SAMPLE_FILE_RELATIVE_PATH}.`,
  "Depois rode o comando `node --version` para registrar a versão do runtime.",
].join(" ");

const HANDSHAKE_TIMEOUT_MS = 30_000;

function selectPolicy(modeKey: string | undefined, workspaceRoot: string): PermissionPolicy | undefined {
  if (modeKey === "permissiva") {
    return permissivePolicy();
  }
  if (modeKey === "restritiva") {
    return restrictivePolicy(workspaceRoot);
  }
  return undefined;
}

function exitWithUsage(): never {
  console.error("uso: tsx src/m4-permissions/main.ts <claude|codex|opencode> <permissiva|restritiva>");
  console.error("mesmo agente, mesmo prompt — só a política muda o comportamento");
  process.exit(1);
}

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
  } else if (update.sessionUpdate === "tool_call") {
    console.log(`\n🔧 tool_call [${update.kind ?? "other"}] ${update.title}`);
  } else if (update.sessionUpdate === "tool_call_update" && update.status) {
    console.log(`   ↳ ${update.toolCallId}: ${update.status}`);
  }
}

async function authenticateIfNeeded(
  ctx: acp.ClientContext,
  init: acp.InitializeResponse,
  installHint: string,
): Promise<void> {
  const authMethods = init.authMethods ?? [];
  if (authMethods.length === 0) {
    return;
  }
  const ids = authMethods.map((method) => method.id);
  console.log(`🔑 métodos de auth oferecidos: ${ids.join(", ")}`);
  let lastError: unknown;
  for (const methodId of ids) {
    try {
      await withTimeout(
        ctx.request(acp.methods.agent.authenticate, { methodId }),
        HANDSHAKE_TIMEOUT_MS,
        "authenticate",
      );
      console.log(`✅ autenticado via "${methodId}"`);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  console.error("\n🔒 nenhum método de auth funcionou.");
  console.error(`   → ${installHint}`);
  if (lastError) {
    console.error(`   detalhe: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
  }
  process.exitCode = 2;
  throw new Error("autenticação falhou");
}

async function main() {
  const agentKey = process.argv[2];
  const agent = agentKey ? AGENTS[agentKey] : undefined;
  const workspaceRoot = resolve(process.cwd());
  const policy = selectPolicy(process.argv[3], workspaceRoot);
  if (!agent || !policy) {
    exitWithUsage();
  }

  const stagingDir = join(workspaceRoot, ".m4-staging");
  const workspace = new AuditedWorkspace(workspaceRoot, stagingDir);
  const sampleFilePath = workspace.seedVirtualFile(SAMPLE_FILE_RELATIVE_PATH, SAMPLE_FILE_CONTENT);

  console.log(`🛡️ política ativa: ${policy.name}`);
  console.log(`📁 workspace real: ${workspaceRoot}`);
  console.log(`📦 staging: ${stagingDir}`);
  console.log(`🌱 arquivo virtual (só existe no staging): ${sampleFilePath}\n`);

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
      .client({ name: "m4-permissions" })
      .onRequest(acp.methods.client.session.requestPermission, (ctx) => {
        const toolCall = ctx.params.toolCall;
        const decision = decide(policy, toolCall);
        const option = chooseOption(decision.effect, ctx.params.options);
        const label = toolCall.title ?? toolCall.toolCallId;
        console.log(`\n🛂 o agente pediu permissão [${toolCall.kind ?? "other"}]: ${label}`);
        console.log(`   política "${policy.name}" → ${decision.effect} — ${decision.reason}`);
        workspace.record(
          "permission",
          label,
          `${decision.effect} via opção "${option.name}" — ${decision.reason}`,
        );
        return { outcome: { outcome: "selected", optionId: option.optionId } };
      })
      .onRequest(acp.methods.client.fs.readTextFile, (ctx) => workspace.readTextFile(ctx.params))
      .onRequest(acp.methods.client.fs.writeTextFile, (ctx) => workspace.writeTextFile(ctx.params))
      .connectWith(stream, async (ctx) => {
        const init = await withTimeout(
          ctx.request(acp.methods.agent.initialize, {
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
            clientInfo: { name: "m4-permissions", title: "M4 Permissions", version: "1.0.0" },
          }),
          HANDSHAKE_TIMEOUT_MS,
          "initialize",
        );
        console.log(`✅ conectado (protocolo v${init.protocolVersion}) — agente: ${init.agentInfo?.name ?? agentKey}`);

        await authenticateIfNeeded(ctx, init, agent.install);

        console.log(`💬 prompt: ${PROMPT}\n`);

        return ctx.buildSession(workspaceRoot).withSession(async (session) => {
          session.prompt(PROMPT);
          for (;;) {
            const message = await session.nextUpdate();
            if (message.kind === "stop") {
              return message.response;
            }
            renderUpdate(message.update);
          }
        });
      });

    console.log(`\n\n🏁 fim do turno — stopReason: ${res.stopReason}`);
  } catch (err) {
    console.error(`\n[erro] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = process.exitCode ?? 1;
  } finally {
    workspace.printAuditLog();
    child.kill();
    process.exit(process.exitCode ?? 0);
  }
}

main();
