#!/bin/sh
# loopy-cleanup.sh <root> <worktree-path> <branch> — idempotente por design.
root="$1"; wt="$2"; branch="$3"
if [ -d "$wt" ]; then
  git -C "$root" worktree remove --force "$wt" || true
fi
git -C "$root" worktree prune
if git -C "$root" show-ref --verify --quiet "refs/heads/$branch"; then
  git -C "$root" branch -D "$branch" || true
fi
exit 0
