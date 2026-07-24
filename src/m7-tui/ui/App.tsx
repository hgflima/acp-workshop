import { Box, Text, useApp, useStdin } from "ink";
import { useEffect, useReducer, useRef } from "react";
import type { PermissionOption, RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { emptyTranscriptState, reduceTranscript } from "../transcript";
import type { ClientEvent, Outcome, SessionSource } from "../types";
import { StatusBar } from "./StatusBar";
import { TranscriptView } from "./TranscriptView";

type Props = {
  source: SessionSource;
  // Quantos turnos gravados o autoplay reproduz antes de desmontar (DD7).
  autoTurns: number;
};

export function App({ source, autoTurns }: Props) {
  const [state, dispatch] = useReducer(reduceTranscript, undefined, emptyTranscriptState);
  const { exit } = useApp();
  const { isRawModeSupported } = useStdin();
  // Sem raw mode não há teclado (F5): o replay toca em autoplay até o fim e desmonta (DD7).
  const autoplay = !isRawModeSupported;
  const remainingTurns = useRef(autoTurns);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const schedule = (run: () => void, delay: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        run();
      }, delay);
      timers.add(timer);
    };
    const startNextTurn = () => {
      if (remainingTurns.current <= 0) return;
      remainingTurns.current -= 1;
      source.prompt("");
    };
    const handleEvent = (event: ClientEvent) => {
      dispatch(event);
      if (!autoplay) return;
      if (event.kind === "permission") answerPermission(event.params, event.respond, dispatch);
      else if (event.kind === "stop") {
        if (remainingTurns.current > 0) schedule(startNextTurn, 350);
        else schedule(exit, 250);
      }
    };
    const unsubscribe = source.subscribe(handleEvent);
    // Autoplay: dispara o primeiro turno ou, sem turnos gravados, desmonta após o preâmbulo.
    if (autoplay) {
      schedule(remainingTurns.current > 0 ? startNextTurn : exit, remainingTurns.current > 0 ? 50 : 250);
    }
    return () => {
      unsubscribe();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [source, autoplay, exit]);

  return (
    <Box flexDirection="column">
      <TranscriptView items={state.items} />
      <StatusBar
        info={source.info}
        turn={state.turn}
        usage={state.usage}
        currentModeId={state.currentModeId}
      />
      <Text dimColor>
        {autoplay
          ? "modo não-interativo — reproduzindo sem teclado"
          : "modo interativo — o teclado é habilitado pelo Composer"}
      </Text>
    </Box>
  );
}

// Autoplay não tem humano para o modal (T7): concede a permissão sozinho e registra a decisão.
function answerPermission(
  params: RequestPermissionRequest,
  respond: (outcome: Outcome) => void,
  dispatch: (event: ClientEvent) => void,
): void {
  const option = pickPermissionOption(params.options);
  if (!option) {
    respond({ outcome: "cancelled" });
    dispatch({ kind: "note", text: "⚙ permissão recusada — o agente não ofereceu opção de permitir (autoplay)" });
    return;
  }
  respond({ outcome: "selected", optionId: option.optionId });
  dispatch({ kind: "note", text: `⚙ permissão '${option.name}' concedida automaticamente (autoplay)` });
}

function pickPermissionOption(options: PermissionOption[]): PermissionOption | null {
  return (
    options.find((option) => option.kind === "allow_once") ??
    options.find((option) => option.kind === "allow_always") ??
    null
  );
}
