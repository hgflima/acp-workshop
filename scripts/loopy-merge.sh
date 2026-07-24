#!/bin/sh
# loopy-merge.sh <root> <branch> <task-id> <task-title>
# Merge da branch da task no parent, tolerante ao índice/working tree do root
# estarem sujos — o modo de falha mais comum, porque o humano segue mexendo no
# repo enquanto o loop roda.
root="$1"; branch="$2"; task_id="$3"; task_title="$4"

# Sobra de uma tentativa anterior faria este merge falhar antes de começar.
if git -C "$root" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
  echo "[loopy] merge pendente no root — abortando antes de retentar"
  git -C "$root" merge --abort || true
fi

# O git recusa o merge quando o índice diverge do HEAD, mesmo em arquivos que o
# merge não tocaria. --autostash guarda e restaura essas mudanças. O conteúdo
# volta intacto, mas restaurado como não-staged: um `git rm --cached` ou `git
# add` preparado antes do merge precisa ser refeito.
if [ -n "$(git -C "$root" status --porcelain)" ]; then
  echo "[loopy] root sujo — usando --autostash; o conteúdo volta, o staging não"
fi

git -C "$root" merge --no-ff --autostash "$branch" -m "merge($task_id): $task_title"
status=$?

# Restauração do autostash pode conflitar; nesse caso o git preserva a entrada.
if [ $status -ne 0 ] && git -C "$root" stash list | grep -q .; then
  echo "[loopy] ATENÇÃO: há stash pendente no root — confira 'git stash list'"
fi
exit $status
