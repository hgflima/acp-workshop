#!/bin/sh
# Gate de testes tolerante ao começo da change: o script `test` nasce na T1 e o
# primeiro *.test.ts na T2. A partir daí é gate duro.
if ! grep -q '"test"[[:space:]]*:' package.json; then
  echo "[loopy] npm script \"test\" ainda não existe — pulando"; exit 0
fi
if [ -z "$(find src -name '*.test.ts' -print -quit)" ]; then
  echo "[loopy] nenhum *.test.ts ainda — pulando"; exit 0
fi
exec npm test
