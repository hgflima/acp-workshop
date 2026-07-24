import { spawn } from "node:child_process";
import { Writable, Readable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

const HANDSHAKE_TIMEOUT_MS = 30_000;

const CLIENT_INFO = { name: "m2-handshake", title: "M2 Handshake", version: "1.0.0" };

const CLIENT_CAPABILITIES = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
};

export type AgentConnection = {
  ctx: acp.ClientContext;
  init: acp.InitializeResponse;
  close: () => void;
};

export async function connectAgent(command: string, args: string[]): Promise<AgentConnection> {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
  const spawnFailure = new Promise<never>((_, reject) => {
    child.on("error", (error) => {
      reject(new Error(`não consegui subir "${command}": ${error.message}`));
    });
  });

  const input = Writable.toWeb(child.stdin!);
  const output = Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>;
  const connection = buildPermissiveClient().connect(acp.ndJsonStream(input, output));

  const close = () => {
    connection.close();
    child.kill();
  };

  try {
    const init = await Promise.race([spawnFailure, initialize(connection.agent)]);
    await authenticateWhenOffered(connection.agent, init);
    return { ctx: connection.agent, init, close };
  } catch (error) {
    close();
    throw error;
  }
}

function buildPermissiveClient(): acp.ClientApp {
  return acp
    .client({ name: CLIENT_INFO.name })
    .onRequest(acp.methods.client.session.requestPermission, (request) => {
      const options = request.params.options;
      const chosen =
        options.find((option) => option.kind === "allow_once" || option.kind === "allow_always") ??
        options[0];
      return { outcome: { outcome: "selected", optionId: chosen.optionId } };
    })
    .onRequest(acp.methods.client.fs.readTextFile, () => ({ content: "" }))
    .onRequest(acp.methods.client.fs.writeTextFile, () => ({}));
}

function initialize(ctx: acp.ClientContext): Promise<acp.InitializeResponse> {
  return withTimeout(
    ctx.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: CLIENT_CAPABILITIES,
      clientInfo: CLIENT_INFO,
    }),
    HANDSHAKE_TIMEOUT_MS,
    "initialize",
  );
}

async function authenticateWhenOffered(
  ctx: acp.ClientContext,
  init: acp.InitializeResponse,
): Promise<void> {
  const methodIds = (init.authMethods ?? []).map((method) => method.id).filter(Boolean);
  if (methodIds.length === 0) return;

  console.log(`métodos de auth oferecidos pelo agente: ${methodIds.join(", ")}`);
  let lastError: unknown;
  for (const methodId of methodIds) {
    try {
      await withTimeout(
        ctx.request(acp.methods.agent.authenticate, { methodId }),
        HANDSHAKE_TIMEOUT_MS,
        "authenticate",
      );
      console.log(`autenticado via "${methodId}"`);
      return;
    } catch (error) {
      lastError = error;
    }
  }

  const detail = lastError instanceof Error ? ` — último erro: ${lastError.message}` : "";
  throw new Error(`nenhum método de autenticação funcionou${detail}`);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(
        () => reject(new Error(`timeout de ${ms}ms em ${label} — o adapter não respondeu`)),
        ms,
      ).unref(),
    ),
  ]);
}
