import assert from "node:assert/strict";
import test from "node:test";
import { applyKey, EMPTY_DRAFT } from "./ui/Composer";
import type { Draft } from "./ui/Composer";

// Chave "vazia": nenhum modificador de navegação ligado (o subconjunto que o editor consulta).
const NO_KEY = { leftArrow: false, rightArrow: false, backspace: false, delete: false } as const;
type EditKey = Record<keyof typeof NO_KEY, boolean>;

function key(overrides: Partial<EditKey>): EditKey {
  return { ...NO_KEY, ...overrides };
}

function typeText(start: Draft, text: string): Draft {
  let draft = start;
  for (const char of text) draft = applyKey(draft, char, NO_KEY);
  return draft;
}

test("digitar insere caracteres e avança o cursor", () => {
  const draft = typeText(EMPTY_DRAFT, "oi");
  assert.equal(draft.value, "oi");
  assert.equal(draft.cursor, 2);
});

test("a seta esquerda reposiciona o cursor e a inserção acontece no meio", () => {
  let draft = typeText(EMPTY_DRAFT, "ac");
  draft = applyKey(draft, "", key({ leftArrow: true })); // cursor 2 → 1
  draft = applyKey(draft, "b", NO_KEY);
  assert.equal(draft.value, "abc");
  assert.equal(draft.cursor, 2);
});

for (const deletionKey of ["backspace", "delete"] as const) {
  test(`${deletionKey} remove o caractere antes do cursor`, () => {
    const draft = applyKey(typeText(EMPTY_DRAFT, "abc"), "", key({ [deletionKey]: true }));
    assert.deepEqual(draft, { value: "ab", cursor: 2 });
  });

  test(`${deletionKey} no início do buffer é no-op`, () => {
    const draft = applyKey(EMPTY_DRAFT, "", key({ [deletionKey]: true }));
    assert.deepEqual(draft, EMPTY_DRAFT);
  });
}

test("as setas respeitam os limites do buffer", () => {
  const atStart = applyKey(EMPTY_DRAFT, "", key({ leftArrow: true }));
  assert.equal(atStart.cursor, 0); // não passa de 0
  const atEnd = applyKey(typeText(EMPTY_DRAFT, "hi"), "", key({ rightArrow: true }));
  assert.equal(atEnd.cursor, 2); // não passa do fim
});

test("colar insere a string inteira e avança o cursor pelo tamanho", () => {
  const draft = applyKey(EMPTY_DRAFT, "colado", NO_KEY);
  assert.equal(draft.value, "colado");
  assert.equal(draft.cursor, 6);
});
