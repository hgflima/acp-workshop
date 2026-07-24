import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as acp from "@agentclientprotocol/sdk";
import { selectAgent } from "./agents";
import { connectAgent } from "./connect-agent";

const WORKSPACE = resolve(process.cwd());
const CONTEXT_FILE = resolve(WORKSPACE, "package.json");
const QUESTION_ABOUT_PROTOCOL = "Responda em uma frase: o que é o Agent Client Protocol?";
const QUESTION_ABOUT_FILE = "Responda em uma frase: o que o package.json deste projeto descreve?";

async function main(): Promise<void> {
  const { key, spec } = selectAgent(process.argv);
  console.log(`subindo o agente "${key}": ${spec.command} ${spec.args.join(" ")}\n`);
  try {
    const agent = await connectAgent(spec.command, spec.args);
    try {
      reportNegotiation(key, agent.init);
      await runTwoConcurrentSessions(agent.ctx, agent.init);
    } finally {
      agent.close();
    }
  } catch (error) {
    console.error(`\nerro: ${error instanceof Error ? error.message : String(error)}`);
    console.error(`preparo necessário: ${spec.install}`);
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}

function reportNegotiation(agentKey: string, init: acp.InitializeResponse): void {
  const capabilities = init.agentCapabilities;
  const promptCapabilities = capabilities?.promptCapabilities;
  console.log(
    `handshake concluído: protocolo v${init.protocolVersion}, agente "${init.agentInfo?.name ?? agentKey}"`,
  );
  console.log("capabilities negociadas:");
  console.log(`  session/load .............. ${describeSupport(capabilities?.loadSession)}`);
  console.log(`  prompt com imagem ......... ${describeSupport(promptCapabilities?.image)}`);
  console.log(`  prompt com áudio .......... ${describeSupport(promptCapabilities?.audio)}`);
  console.log(`  contexto embutido ......... ${describeSupport(promptCapabilities?.embeddedContext)}`);
  console.log(`  MCP via HTTP .............. ${describeSupport(capabilities?.mcpCapabilities?.http)}`);
}

function describeSupport(flag: boolean | null | undefined): string {
  return flag === true ? "suportado" : "não suportado";
}

async function runTwoConcurrentSessions(
  ctx: acp.ClientContext,
  init: acp.InitializeResponse,
): Promise<void> {
  console.log(`\nabrindo duas sessões concorrentes na mesma conexão (cwd: ${WORKSPACE})\n`);
  await Promise.all([
    runTurn(ctx, "sessão A", QUESTION_ABOUT_PROTOCOL),
    runTurn(ctx, "sessão B", buildFileContextPrompt(init)),
  ]);
  console.log("\nas duas sessões rodaram no mesmo processo do agente: uma conexão, N sessões.");
}

async function runTurn(
  ctx: acp.ClientContext,
  label: string,
  prompt: string | acp.ContentBlock[],
): Promise<void> {
  await ctx.buildSession(WORKSPACE).withSession(async (session) => {
    console.log(`[${label}] criada: sessionId ${session.sessionId}`);
    const [response, answer] = await Promise.all([session.prompt(prompt), session.readText()]);
    console.log(`[${label}] resposta: ${singleLine(answer)}`);
    console.log(`[${label}] turno encerrado: stopReason "${response.stopReason}"`);
  });
}

function buildFileContextPrompt(init: acp.InitializeResponse): acp.ContentBlock[] {
  const question: acp.ContentBlock = { type: "text", text: QUESTION_ABOUT_FILE };
  const uri = pathToFileURL(CONTEXT_FILE).href;
  if (init.agentCapabilities?.promptCapabilities?.embeddedContext === true) {
    console.log("[sessão B] embeddedContext suportado: o conteúdo do arquivo vai embutido no prompt");
    return [
      question,
      {
        type: "resource",
        resource: {
          uri,
          mimeType: "application/json",
          text: readFileSync(CONTEXT_FILE, "utf8"),
        },
      },
    ];
  }
  console.log(
    "[sessão B] embeddedContext não suportado: degradando para resource_link, a baseline que todo agente aceita",
  );
  return [question, { type: "resource_link", uri, name: basename(CONTEXT_FILE) }];
}

function singleLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

main();
