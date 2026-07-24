#!/bin/sh
# loopy-worktree.sh <root> <branch> <worktree-path> <parent-branch> — idempotente
# por design.
# `git worktree add -b` sai 255 quando a branch já existe, e ela sobrevive a
# qualquer escalonamento sob `keep_worktree: true`. Basta editar o loopy.yml
# para o checkpoint invalidar e a task pausada recomeçar do zero: sem esta
# guarda ela morre no primeiro step e leva junto todas as que dependem dela.
root="$1"; branch="$2"; wt="$3"; parent="$4"

# `$wt` chega relativo ao root; um cd único faz git e teste de diretório
# concordarem sobre o que ele aponta.
cd "$root" || exit 1

# Registro sobrevivente de worktree cujo diretório foi apagado à mão também
# derruba o add.
git worktree prune

if [ -d "$wt" ]; then
  current=$(git -C "$wt" branch --show-current 2>/dev/null)
  if [ "$current" = "$branch" ]; then
    echo "[loopy] worktree $wt já está em $branch — reaproveitando"
    exit 0
  fi
  echo "[loopy] ERRO: $wt existe mas está em '${current:-detached/não-worktree}', esperado '$branch'" >&2
  exit 1
fi

if git show-ref --verify --quiet "refs/heads/$branch"; then
  echo "[loopy] branch $branch já existe — anexando worktree sem recriá-la"
  exec git worktree add "$wt" "$branch"
fi

exec git worktree add -b "$branch" "$wt" "$parent"
