#!/usr/bin/env bash
# Copy the saved state from the bot-state branch into the data folder.
set -euo pipefail

BRANCH="${STATE_BRANCH:-bot-state}"
REMOTE="${STATE_REMOTE:-origin}"
DATA="${PITCHPILOT_DATA_DIR:-data}"
PARENT_FILE="$(git rev-parse --absolute-git-dir)/pitchpilot-state-parent"

rm -f "$PARENT_FILE"
mkdir -p "$DATA"

# Exit code 2 means "branch does not exist". Any other failure must stop the run,
# otherwise a network error could look like an empty portfolio.
code=0
git ls-remote --exit-code --heads "$REMOTE" "refs/heads/$BRANCH" >/dev/null || code=$?
if [ "$code" -eq 2 ]; then
  echo "No saved state yet: a new paper portfolio will be created."
  exit 0
elif [ "$code" -ne 0 ]; then
  echo "Could not read the remote repository (git exit $code)." >&2
  exit 1
fi

git fetch --no-tags --depth=1 "$REMOTE" "refs/heads/$BRANCH"
sha="$(git rev-parse FETCH_HEAD)"
git archive --format=tar "$sha" | tar -x -C "$DATA"
echo "$sha" > "$PARENT_FILE"
echo "Restored state from $BRANCH (${sha:0:8})."
