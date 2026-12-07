#!/bin/sh
# PreToolUse hook (Bash): block commands that could print API keys from the environment.
# Blocks any mention of ANTHROPIC_API_KEY or OPENAI_API_KEY, printenv, and env, set, export -p or
# declare -x used to list variables. Run such commands yourself with `!` when needed.

cmd=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input.command??"")}catch{}})')
[ -n "$cmd" ] || exit 0

block() {
  printf 'Blocked by .claude/hooks/guard-secrets.sh: %s\nAgents never read or print API keys.\n' "$1" >&2
  exit 2
}

printf '%s' "$cmd" | grep -Eq '(ANTHROPIC|OPENAI)_API_KEY' && block "command names an API key variable"

# One command per line: split chains, pipes and subshells.
printf '%s\n' "$cmd" | tr ';&|()`' '\n\n\n\n\n\n' | while IFS= read -r part; do
  words=$(printf '%s' "$part" | sed -E 's/^[[:space:]]+//; s/^(sudo|command|exec|builtin)[[:space:]]+//')
  printf '%s' "$words" | grep -Eq '^printenv([[:space:]]|$)' && block "printenv"
  # A bare env (optionally with -0/-u/-i flags only) lists the environment.
  printf '%s' "$words" | grep -Eq '^env([[:space:]]+-[^[:space:]]*)*[[:space:]]*$' && block "env without a command"
  printf '%s' "$words" | grep -Eq '^(set|export[[:space:]]+-p|declare[[:space:]]+-[a-zA-Z]*[xp])[[:space:]]*$' && block "listing variables"
  :
done
# block() exits the piped while-loop subshell; pass its status on.
exit $?
