#!/bin/sh
# Stop hook: once per stop, reminds Claude to add a CHANGELOG.md entry when extension files
# (src/ or public/) differ from HEAD but CHANGELOG.md does not. Never blocks twice in a row.
input=$(cat)
[ "$(printf '%s' "$input" | jq -r '.stop_hook_active // false')" = true ] && exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
git rev-parse --verify -q HEAD >/dev/null || exit 0

changed=$( { git diff --name-only HEAD -- src public; git ls-files --others --exclude-standard -- src public; } | sort -u )
[ -z "$changed" ] && exit 0
# Any uncommitted change to CHANGELOG.md (or a new, untracked one) counts as updated.
if ! git ls-files --error-unmatch CHANGELOG.md >/dev/null 2>&1 || ! git diff --quiet HEAD -- CHANGELOG.md; then
  exit 0
fi

files=$(printf '%s\n' "$changed" | head -10 | sed 's/^/  /')
jq -n --arg files "$files" '{
  decision: "block",
  reason: ("These extension files changed since the last commit, but CHANGELOG.md did not:\n" + $files + "\nIf users would notice the change, add a line under ## Unreleased in CHANGELOG.md (see CLAUDE.md). If it is internal only (refactor, tests, tooling), no entry is needed: say so and finish.")
}'
