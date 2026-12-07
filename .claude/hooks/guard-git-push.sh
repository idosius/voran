#!/bin/sh
# PreToolUse hook (Bash): block git pushes that rewrite or delete remote history or target main.
# Blocks --force, --force-with-lease, -f (also in combined short flags), +refspecs, --mirror,
# --delete/-d, :branch deletions, any push naming main, and a bare push while on main.
cd "$CLAUDE_PROJECT_DIR" 2>/dev/null || true

cmd=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input.command??"")}catch{}})')
[ -n "$cmd" ] || exit 0

block() {
  printf 'Blocked by .claude/hooks/guard-git-push.sh: %s\nPush a feature branch without force; humans handle main and history rewrites.\n' "$1" >&2
  exit 2
}

# One git command per line: split chains, pipes and subshells.
printf '%s\n' "$cmd" | tr ';&|()' '\n\n\n\n\n' | while IFS= read -r part; do
  printf '%s\n' "$part" | grep -Eq '(^|[[:space:]/])git([[:space:]].*)?[[:space:]]push([[:space:]]|$)' || continue
  args=" $(printf '%s' "$part" | sed -E 's/.*[[:space:]]push([[:space:]]|$)//') "

  printf '%s' "$args" | grep -Eq '[[:space:]](--force|--force-with-lease|--force-if-includes|--mirror|--delete|--prune)([=[:space:]]|$)' \
    && block "force, mirror, delete or prune push"
  printf '%s' "$args" | grep -Eq '[[:space:]]-[a-zA-Z]*[fd][a-zA-Z]*([[:space:]]|$)' \
    && block "-f/-d push"
  printf '%s' "$args" | grep -Eq '[[:space:]]\+[^[:space:]]' \
    && block "+refspec (force) push"
  printf '%s' "$args" | grep -Eq '[[:space:]]:[^[:space:]]' \
    && block ":branch (delete) push"
  printf '%s' "$args" | grep -Eq '[[:space:]]([^[:space:]]*:)?(refs/heads/)?main([[:space:]]|$)' \
    && block "push to main"

  # No refspec: git pushes the current branch.
  positional=$(printf '%s' "$args" | tr ' ' '\n' | grep -Ev '^(-|$)' | wc -l | tr -d ' ')
  if [ "$positional" -le 1 ] && [ "$(git branch --show-current 2>/dev/null)" = main ]; then
    block "push from main"
  fi
  :
done
# block() exits the piped while-loop subshell; pass its status on.
exit $?
