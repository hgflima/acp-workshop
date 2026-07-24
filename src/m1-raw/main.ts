import { resolve } from "node:path";
import type {
  AuthMethod,
  InitializeResponse,
  NewSessionResponse,
  PromptResponse,
  RequestPermissionRequest,
} from "@agentclientprotocol/sdk";
import { AgentProcess, chooseAgent, withTimeout, type JsonRpcMessage } from "./transport";

const USAGE = "uso: tsx src/m1-raw/main.ts [claude|codex|opencode]   (padrão: claude)";
const DEFAULT_AGENT = "claude";
const QUESTION = "Responda em uma frase: o que é o Agent Client Protocol?";
const HANDSHAKE_TIMEOUT_MS = 30_000;
const PROMPT_TIMEOUT_MS = 120_000;

const agent = chooseAgent(process.argv[2], USAGE, DEFAULT_AGENT);

console.log(`subprocesso: ${agent.command} ${agent.args.join(" ")}`);
console.log("cada linha enviada ao stdin aparece como →, cada linha lida do stdout como ←\n");

const connection = new AgentProcess(agent, {
  logLine: (arrow, line) => console.log(`${arrow} ${line}`),
  onAgentMessage: answerAgentMessage,
});

function answerAgentMessage(message: JsonRpcMessage): void {
  if (message.id === undefined || message.method === undefined) return;
  if (message.method === "session/request_permission") {
    const { options } = message.params as RequestPermissionRequest;
    const allowOption =
      options.find((option) => option.kind === "allow_once" || option.kind === "allow_always") ?? options[0];
    connection.respond(message.id, { outcome: { outcome: "selected", optionId: allowOption.optionId } });
    return;
  }
  connection.respondWithError(message.id, -32601, `este client cru não implementa ${message.method}`);
}

async function authenticateWithFirstWorkingMethod(authMethods: AuthMethod[]): Promise<void> {
  for (const method of authMethods) {
    try {
      await withTimeout(
        connection.request("authenticate", { methodId: method.id }),
        HANDSHAKE_TIMEOUT_MS,
        "authenticate",
      );
      console.log(`\nautenticado via "${method.id}"`);
      return;
    } catch {
      console.log(`\nmétodo de auth "${method.id}" falhou, tentando o próximo`);
    }
  }
  throw new Error(`nenhum método de autenticação funcionou — ${agent.install}`);
}

try {
  console.log("passo 1 — initialize: o handshake que negocia versão e capabilities\n");
  const initializeResponse = await withTimeout(
    connection.request<InitializeResponse>("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "m1-raw", version: "1.0.0" },
    }),
    HANDSHAKE_TIMEOUT_MS,
    "initialize",
  );

  console.log("\nresposta do initialize, formatada:");
  console.log(JSON.stringify(initializeResponse, null, 2));

  if (initializeResponse.authMethods && initializeResponse.authMethods.length > 0) {
    await authenticateWithFirstWorkingMethod(initializeResponse.authMethods);
  }

  console.log("\npasso 2 — session/new: o agente cria uma sessão ancorada num cwd\n");
  const sessionResponse = await withTimeout(
    connection.request<NewSessionResponse>("session/new", {
      cwd: resolve(process.cwd()),
      mcpServers: [],
    }),
    HANDSHAKE_TIMEOUT_MS,
    "session/new",
  );

  console.log(`\nsessão criada: ${sessionResponse.sessionId}`);

  console.log("\npasso 3 — session/prompt: um turno de conversa, updates chegam em streaming\n");
  const promptResponse = await withTimeout(
    connection.request<PromptResponse>("session/prompt", {
      sessionId: sessionResponse.sessionId,
      prompt: [{ type: "text", text: QUESTION }],
    }),
    PROMPT_TIMEOUT_MS,
    "session/prompt",
  );

  console.log(`\nfim do turno — stopReason: ${promptResponse.stopReason}`);
} catch (error) {
  console.error(`\n[erro] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  connection.kill();
  process.exit(process.exitCode ?? 0);
}
