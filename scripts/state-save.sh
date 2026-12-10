#!/usr/bin/env bash
# Commit the data folder to the bot-state branch without touching your code branch.
# Never force-pushes: if the branch moved underneath us, the run fails instead.
set -euo pipefail

BRANCH="${STATE_BRANCH:-bot-state}"
REMOTE="${STATE_REMOTE:-origin}"
DATA="${PITCHPILOT_DATA_DIR:-data}"
GIT_DIR_PATH="$(git rev-parse --absolute-git-dir)"
PARENT_FILE="$GIT_DIR_PATH/pitchpilot-state-parent"
INDEX="$GIT_DIR_PATH/pitchpilot-state-index"

rm -f "$INDEX"
trap 'rm -f "$INDEX"' EXIT

GIT_INDEX_FILE="$INDEX" git -C "$DATA" --git-dir="$GIT_DIR_PATH" --work-tree=. \
  add -A -f -- . ':(exclude)run.lock' ':(exclude)*.tmp' ':(exclude).gitkeep'

files="$(GIT_INDEX_FILE="$INDEX" git ls-files | wc -l)"
parent=""
[ -f "$PARENT_FILE" ] && parent="$(cat "$PARENT_FILE")"

if [ "$files" -eq 0 ]; then
  if [ -z "$parent" ]; then
    echo "Nothing to save."
    exit 0
  fi
  if [ "${ALLOW_EMPTY_STATE:-0}" != "1" ]; then
    echo "Refusing to replace saved state with an empty folder." >&2
    exit 1
  fi
fi

tree="$(GIT_INDEX_FILE="$INDEX" git write-tree)"
if [ -n "$parent" ] && [ "$tree" = "$(git rev-parse "$parent^{tree}")" ]; then
  echo "State unchanged."
  exit 0
fi

export GIT_AUTHOR_NAME="pitchpilot-bot" GIT_COMMITTER_NAME="pitchpilot-bot"
export GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"
export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
message="state: $(date -u +%Y-%m-%dT%H:%M:%SZ) [skip ci]"
if [ -n "$parent" ]; then
  commit="$(git commit-tree "$tree" -p "$parent" -m "$message")"
else
  commit="$(git commit-tree "$tree" -m "$message")"
fi

for attempt in 1 2 3; do
  if git push "$REMOTE" "$commit:refs/heads/$BRANCH"; then
    echo "$commit" > "$PARENT_FILE"
    echo "State saved to $BRANCH."
    exit 0
  fi
  sleep $((attempt * ${STATE_RETRY_DELAY:-3}))
done
echo "Could not push the state. The previous saved state is unchanged." >&2
exit 1
