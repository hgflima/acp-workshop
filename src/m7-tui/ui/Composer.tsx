import { Box, Text, useInput } from "ink";
import type { Key } from "ink";
import { useState } from "react";

// Buffer de edição do prompt: texto + posição do cursor. Puro, para ser testável sem Ink.
export type Draft = { value: string; cursor: number };
export const EMPTY_DRAFT: Draft = { value: "", cursor: 0 };

// Só o subconjunto do Key do Ink que o editor consulta — deixa `applyKey` livre de Ink.
type EditKey = Pick<Key, "leftArrow" | "rightArrow" | "backspace" | "delete">;

// Um caractere/tecla de navegação → novo buffer. Backspace e delete removem antes do cursor.
export function applyKey(draft: Draft, input: string, key: EditKey): Draft {
  if (key.leftArrow) return moveCursor(draft, -1);
  if (key.rightArrow) return moveCursor(draft, 1);
  if (key.backspace || key.delete) return removeBeforeCursor(draft);
  if (!input) return draft; // teclas sem texto (setas verticais, Tab) não editam
  return insertAtCursor(draft, input);
}

function moveCursor(draft: Draft, offset: -1 | 1): Draft {
  const cursor = offset < 0
    ? Math.max(0, draft.cursor - 1)
    : Math.min(draft.value.length, draft.cursor + 1);
  return { ...draft, cursor };
}

function removeBeforeCursor(draft: Draft): Draft {
  if (draft.cursor === 0) return draft;
  const cursor = draft.cursor - 1;
  return {
    value: draft.value.slice(0, cursor) + draft.value.slice(draft.cursor),
    cursor,
  };
}

function insertAtCursor(draft: Draft, input: string): Draft {
  return {
    value: draft.value.slice(0, draft.cursor) + input + draft.value.slice(draft.cursor),
    cursor: draft.cursor + input.length,
  };
}

type ComposerProps = {
  disabled: boolean;
  onSubmit: (text: string) => void;
  onCancel: () => void;
};

// Input próprio via useInput (nada de ink-text-input, que brigaria com Tab/↑/↓ do autocomplete).
// SÓ é montado quando isRawModeSupported (DD7/F5): o App faz a guarda antes de renderizar.
export function Composer({ disabled, onSubmit, onCancel }: ComposerProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  useInput((input, key) => {
    if (key.escape) return onCancel(); // precedência do Esc (T10 amplia com modal/palette)
    if (disabled) return; // turno em voo: nada além do Esc passa
    if (key.return) {
      onSubmit(draft.value);
      setDraft(EMPTY_DRAFT);
      return;
    }
    if (key.tab || key.ctrl || key.meta) return; // reservados p/ palette (T6) e atalhos globais (T10)
    setDraft((current) => applyKey(current, input, key));
  });

  if (disabled) {
    return (
      <Box>
        <Text color="yellow">{"⏳ "}</Text>
        <Text dimColor>aguarde o turno terminar · Esc cancela</Text>
      </Box>
    );
  }
  return <DraftLine draft={draft} />;
}

// Desenha o prompt com um bloco invertido na posição do cursor.
function DraftLine({ draft }: { draft: Draft }) {
  const before = draft.value.slice(0, draft.cursor);
  const atCursor = draft.value[draft.cursor] ?? " ";
  const after = draft.value.slice(draft.cursor + 1);
  return (
    <Box>
      <Text bold color="cyan">{"❯ "}</Text>
      <Text>{before}</Text>
      <Text inverse>{atCursor}</Text>
      <Text>{after}</Text>
      {draft.value.length === 0 && (
        <Text dimColor>{"  digite um prompt · Enter envia · / abre comandos"}</Text>
      )}
    </Box>
  );
}
