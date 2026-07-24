import type { InitializeResponse } from "@agentclientprotocol/sdk";
import { AgentProcess, chooseAgent, withTimeout, type AgentDefinition } from "./transport";

const USAGE = "uso: tsx src/m1-raw/diff.ts <claude|codex|opencode> <claude|codex|opencode>";
const HANDSHAKE_TIMEOUT_MS = 30_000;

const firstAgent = chooseAgent(process.argv[2], USAGE);
const secondAgent = chooseAgent(process.argv[3], USAGE);

async function fetchInitializeResponse(agent: AgentDefinition & { key: string }): Promise<InitializeResponse> {
  console.log(`consultando initialize de "${agent.key}"...`);
  const connection = new AgentProcess(agent);
  try {
    return await withTimeout(
      connection.request<InitializeResponse>("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "m1-diff", version: "1.0.0" },
      }),
      HANDSHAKE_TIMEOUT_MS,
      `initialize de ${agent.key}`,
    );
  } finally {
    connection.kill();
  }
}

function flattenCapabilities(value: unknown, prefix: string, into: Map<string, string>): void {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, nested] of Object.entries(value)) {
      flattenCapabilities(nested, `${prefix}.${key}`, into);
    }
    return;
  }
  into.set(prefix, JSON.stringify(value));
}

function describeAgentInfo(response: InitializeResponse): string {
  const info = response.agentInfo;
  if (!info) return "não informado";
  return `${info.name} v${info.version}`;
}

function describeAuthMethods(response: InitializeResponse): string {
  const methods = response.authMethods;
  if (!methods || methods.length === 0) return "nenhum";
  return methods.map((method) => method.id).join(", ");
}

try {
  const firstResponse = await fetchInitializeResponse(firstAgent);
  const secondResponse = await fetchInitializeResponse(secondAgent);

  const firstLabel = firstAgent.key;
  const secondLabel = secondAgent.key === firstAgent.key ? `${secondAgent.key} (2)` : secondAgent.key;

  const firstCapabilities = new Map<string, string>();
  const secondCapabilities = new Map<string, string>();
  flattenCapabilities(firstResponse.agentCapabilities ?? {}, "agentCapabilities", firstCapabilities);
  flattenCapabilities(secondResponse.agentCapabilities ?? {}, "agentCapabilities", secondCapabilities);

  const capabilityFields = [...new Set([...firstCapabilities.keys(), ...secondCapabilities.keys()])].sort();

  const rows = [
    {
      campo: "protocolVersion",
      [firstLabel]: String(firstResponse.protocolVersion),
      [secondLabel]: String(secondResponse.protocolVersion),
    },
    {
      campo: "agentInfo",
      [firstLabel]: describeAgentInfo(firstResponse),
      [secondLabel]: describeAgentInfo(secondResponse),
    },
    ...capabilityFields.map((field) => ({
      campo: field,
      [firstLabel]: firstCapabilities.get(field) ?? "ausente",
      [secondLabel]: secondCapabilities.get(field) ?? "ausente",
    })),
    {
      campo: "authMethods",
      [firstLabel]: describeAuthMethods(firstResponse),
      [secondLabel]: describeAuthMethods(secondResponse),
    },
  ];

  console.log("\nmesmo initialize, dois agentes — o que cada um anuncia:\n");
  console.table(rows);
} catch (error) {
  console.error(`\n[erro] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
