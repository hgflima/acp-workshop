import { Box, Text, useInput } from "ink";
import type { Key } from "ink";
import { useState } from "react";
import type { AvailableCommand } from "@agentclientprotocol/sdk";
import { completionFor, filterCommands, paletteTerm } from "../commands";
import { CommandPalette } from "./CommandPalette";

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
  availableCommands: readonly AvailableCommand[];
  onSubmit: (text: string) => void;
  onCancel: () => void;
};

// Input próprio via useInput (nada de ink-text-input, que brigaria com Tab/↑/↓ do autocomplete).
// SÓ é montado quando isRawModeSupported (DD7/F5): o App faz a guarda antes de renderizar.
export function Composer({ disabled, availableCommands, onSubmit, onCancel }: ComposerProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const term = paletteTerm(draft.value);
  const suggestions = term !== null && !dismissed ? filterCommands(term, availableCommands) : [];
  const paletteOpen = suggestions.length > 0;
  const selectedIndex = Math.min(selected, suggestions.length - 1);

  function resetPalette(): void {
    setSelected(0);
    setDismissed(false);
  }

  function resetComposer(): void {
    setDraft(EMPTY_DRAFT);
    resetPalette();
  }

  function complete(value: string): void {
    setDraft({ value, cursor: value.length });
    setSelected(0);
  }

  function submit(): void {
    onSubmit(draft.value);
    resetComposer();
  }

  function moveSelection(offset: -1 | 1): void {
    setSelected(clampSelection(selectedIndex + offset, suggestions.length));
  }

  function handlePaletteKey(key: Key): boolean {
    if (!paletteOpen) return false;
    if (key.upArrow || key.downArrow) {
      moveSelection(key.upArrow ? -1 : 1);
      return true;
    }
    if (!key.tab && !key.return) return false;

    const completion = completionFor(suggestions[selectedIndex]);
    if (key.return && draft.value === completion) submit();
    else complete(completion);
    return true;
  }

  useInput((input, key) => {
    // Precedência do Esc (DD9): palette > turno em voo. O modal (T7) entra acima da palette.
    if (key.escape) {
      if (paletteOpen) setDismissed(true);
      else onCancel();
      return;
    }
    if (disabled) return; // turno em voo: nada além do Esc passa
    if (handlePaletteKey(key)) return;
    if (key.return) return submit();
    if (isReservedKey(key)) return;

    resetPalette();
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
  return (
    <Box flexDirection="column">
      {paletteOpen && <CommandPalette suggestions={suggestions} selected={selectedIndex} />}
      <DraftLine draft={draft} />
    </Box>
  );
}

function isReservedKey(key: Key): boolean {
  return Boolean(key.tab || key.ctrl || key.meta || key.upArrow || key.downArrow);
}

function clampSelection(index: number, suggestionCount: number): number {
  return Math.max(0, Math.min(suggestionCount - 1, index));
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
