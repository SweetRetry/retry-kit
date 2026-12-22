#!/bin/sh
# Check every skill in the index, not the working tree.

MAX_SKILL_LINES=500
failed=0
fail() {
  echo "$1" >&2
  failed=1
}

cd "$(git rev-parse --show-toplevel)" || exit 1
listed=$(git show :README.md | sed -n 's/^- `\([a-z0-9-]*\)`：.*/\1/p')
skills=$(git ls-files 'skills/*/SKILL.md')

for f in $skills; do
  dir=$(dirname "$f")
  skill=$(basename "$dir")
  body=$(git show ":$f")
  yaml=$(git show ":$dir/agents/openai.yaml" 2>/dev/null) || fail "$dir/agents/openai.yaml is missing."

  name=$(printf '%s\n' "$body" | sed -n 's/^name: *//p' | head -n 1)
  [ "$name" = "$skill" ] || fail "$f has name '$name', rename it or the directory so both match."

  claude=implicit
  codex=implicit
  printf '%s\n' "$body" | grep -q '^disable-model-invocation: true' && claude=explicit
  printf '%s\n' "$yaml" | grep -q '^ *allow_implicit_invocation: false' && codex=explicit
  [ "$claude" = "$codex" ] ||
    fail "$skill is $claude in SKILL.md but $codex in agents/openai.yaml, set both to the same policy."

  printf '%s\n' "$listed" | grep -qx "$skill" || fail "$skill has no entry in README.md, add one."

  lines=$(printf '%s\n' "$body" | wc -l | tr -d ' ')
  [ "$lines" -le "$MAX_SKILL_LINES" ] ||
    fail "$f has $lines lines, limit is $MAX_SKILL_LINES. Move detail into reference files."
done

for skill in $listed; do
  printf '%s\n' "$skills" | grep -q "/$skill/SKILL.md$" || fail "README.md lists $skill, which does not exist. Remove the entry."
done

exit $failed
