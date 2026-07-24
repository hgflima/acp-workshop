#!/bin/sh
# loopy-abort-merge.sh <root> — idempotente por design.
# `git merge --abort` sai 128 quando não há MERGE_HEAD, e o merge do root falha
# ANTES de criar MERGE_HEAD sempre que o pré-check recusa (working tree sujo).
# Sem essa guarda o próprio step de recuperação derruba a task.
root="$1"
if git -C "$root" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
  git -C "$root" merge --abort || true
else
  echo "[loopy] nenhum merge em progresso no root — nada a abortar"
fi
exit 0
