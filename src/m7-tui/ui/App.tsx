import { Box, Text, useApp, useStdin, useStdout } from "ink";
import { useEffect, useReducer, useRef } from "react";
import type { PermissionOption, RequestPermissionRequest } from "@agentclientprotocol/sdk";
import { emptyTranscriptState, reduceTranscript } from "../transcript";
import type {
  ClientEvent,
  Outcome,
  SessionSource,
  TranscriptItem,
  TranscriptState,
} from "../types";
import { Composer } from "./Composer";
import { StatusBar } from "./StatusBar";
import { TranscriptView } from "./TranscriptView";

type Props = {
  source: SessionSource;
  // Quantos turnos gravados o autoplay reproduz antes de desmontar (DD7).
  autoTurns: number;
};

// Além dos eventos da fonte (DD2), o App injeta o eco local do prompt do usuário.
type AppAction = ClientEvent | { kind: "user"; text: string };
type AppDispatch = (action: AppAction) => void;

function appReducer(state: TranscriptState, action: AppAction): TranscriptState {
  if (action.kind === "user") {
    const item: TranscriptItem = { kind: "user", id: `user-${state.items.length}`, text: action.text };
    return { ...state, items: [...state.items, item] };
  }
  return reduceTranscript(state, action);
}

export function App({ source, autoTurns }: Props) {
  const [state, dispatch] = useReducer(appReducer, undefined, emptyTranscriptState);
  const { exit } = useApp();
  const { isRawModeSupported } = useStdin();
  const { stdout } = useStdout();
  // Interativo só com teclado (F5) E saída viva (F4). Caso contrário, autoplay (DD7).
  const isInteractive = isRawModeSupported && Boolean(stdout.isTTY);
  const remainingReplayTurns = useRef(autoTurns);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const schedule = (run: () => void, delay: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        run();
      }, delay);
      timers.add(timer);
    };
    const playNextTurn = () => {
      if (remainingReplayTurns.current <= 0) return;
      remainingReplayTurns.current -= 1;
      sendPrompt(source, dispatch, ""); // Enter vazio: usa o prompt gravado
    };
    const handleEvent = (event: ClientEvent) => {
      dispatch(event);
      // Até o modal chegar (T7), a permissão é concedida automaticamente nos dois modos.
      if (event.kind === "permission") answerPermission(event.params, event.respond, dispatch);
      if (!isInteractive && event.kind === "stop") {
        if (remainingReplayTurns.current > 0) schedule(playNextTurn, 350);
        else schedule(exit, 250);
      }
    };
    const unsubscribe = source.subscribe(handleEvent);
    // Autoplay: dispara o primeiro turno ou, sem turnos gravados, desmonta após o preâmbulo.
    if (!isInteractive) {
      const hasReplayTurn = remainingReplayTurns.current > 0;
      schedule(hasReplayTurn ? playNextTurn : exit, hasReplayTurn ? 50 : 250);
    }
    return () => {
      unsubscribe();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [source, isInteractive, exit]);

  const isTurnActive = state.turn !== "ocioso";

  function submitPrompt(text: string): void {
    if (isTurnActive) return; // trava de segurança; o Composer já bloqueia enquanto ocupado
    sendPrompt(source, dispatch, text);
  }

  // Esc só age com turno em voo (DD9): marca o corte no transcript e pede o cancelamento.
  function cancelTurn(): void {
    if (!isTurnActive) return;
    dispatch({ kind: "note", text: "⚠ turno cancelado" });
    source.cancel();
  }

  return (
    <Box flexDirection="column">
      <TranscriptView items={state.items} />
      <StatusBar
        info={source.info}
        turn={state.turn}
        usage={state.usage}
        currentModeId={state.currentModeId}
      />
      {isInteractive ? (
        <Composer
          disabled={isTurnActive}
          availableCommands={state.availableCommands}
          onSubmit={submitPrompt}
          onCancel={cancelTurn}
        />
      ) : (
        <Text dimColor>modo não-interativo — reproduzindo sem teclado</Text>
      )}
    </Box>
  );
}

// Ecoa o texto do usuário (ou o prompt gravado, no Enter vazio do replay — RF10) e avança o turno.
function sendPrompt(source: SessionSource, dispatch: AppDispatch, text: string): void {
  const displayedPrompt = text.length > 0 ? text : nextRecordedPrompt(source);
  if (displayedPrompt) dispatch({ kind: "user", text: displayedPrompt });
  source.prompt(text);
}

// Próximo prompt gravado, quando a fonte é um replay. Fonte de agente real devolve null.
function nextRecordedPrompt(source: SessionSource): string | null {
  return (source as { recordedPrompt?: string | null }).recordedPrompt ?? null;
}

// Autoplay não tem humano para o modal (T7): concede a permissão sozinho e registra a decisão.
function answerPermission(
  params: RequestPermissionRequest,
  respond: (outcome: Outcome) => void,
  dispatch: AppDispatch,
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
