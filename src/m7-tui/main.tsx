import { render } from "ink";
import { createReplaySource, readRecording } from "./replay";
import type { SessionSource } from "./types";
import { App } from "./ui/App";

// Flags que o M7 entende nesta etapa (o agente real chega no T8/T9).
type CliOptions = { agent: string; replayPath: string | null; speed: number; altScreen: boolean };

function parseArgv(argv: string[]): CliOptions {
  const options: CliOptions = { agent: "claude", replayPath: null, speed: 1, altScreen: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--replay") options.replayPath = argv[++index] ?? null;
    else if (arg === "--speed") options.speed = Number(argv[++index]) || 1;
    else if (arg === "--alt-screen") options.altScreen = true;
    else if (!arg.startsWith("-")) options.agent = arg;
  }
  return options;
}

function main(): void {
  const options = parseArgv(process.argv.slice(2));
  if (!options.replayPath) {
    // Fatia vertical offline (T4): a fonte de agente real entra numa etapa posterior.
    process.stderr.write("m7-tui: agente real ainda não disponível nesta etapa — use --replay <arquivo.jsonl>\n");
    process.exit(1);
  }
  const recording = readRecording(options.replayPath);
  const source: SessionSource = createReplaySource(recording, { speed: options.speed });
  const recordedTurnCount = recording.filter((line) => line.kind === "prompt").length;

  const instance = render(<App source={source} autoTurns={recordedTurnCount} />, {
    exitOnCtrlC: false, // DD9 — o duplo toque é nosso
    incrementalRendering: true, // só redesenha linhas alteradas
    alternateScreen: options.altScreen, // padrão inline preserva o scrollback (F8)
  });
  void instance.waitUntilExit().finally(() => source.close());
}

main();
