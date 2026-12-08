---
name: delete-comments
description: Sort the code comments of the Voran codebase (or a given path) into tautology, stale, excuse and decision record, then delete them, file GitHub issues for the excuses and move the decisions into ADRs under docs/adr/, and shrink the eslint-suppressions.json ratchet. Use when asked to delete, clean up or audit comments, or to run /delete-comments.
---

# Delete comments

Voran bans code comments (ADR `docs/adr/0001-decisions-live-in-adrs-not-comments.md`). The `voran/no-comments` rule (`eslint-rules/no-comments.js`) reports every comment except ESLint directives, `/// <reference>` and JSDoc blocks made only of type tags in `.js`/`.mjs` files. Comments that predate the rule are counted per file in `eslint-suppressions.json` (ESLint bulk suppressions): new ones fail lint, and a deleted one fails lint until the count is pruned. This skill removes the remaining ones.

Argument: a path or glob to limit the run (default: every file in `eslint-suppressions.json`).

## 1. List the comments

```sh
echo '{}' > "$TMPDIR/no-suppressions.json"
npx eslint --pass-on-unpruned-suppressions --suppressions-location "$TMPDIR/no-suppressions.json" -f json <files> \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const f of JSON.parse(s))for(const m of f.messages)if(m.ruleId==="voran/no-comments")console.log(`${f.filePath}:${m.line}`)})'
```

The empty suppressions file shows the suppressed comments too. Files ESLint ignores (`eval/`, `.claude/`) are outside the rule; include them only when the argument names them. Read each comment with the code around it. Consecutive line comments are one comment.

## 2. Sort each comment

- **Tautology**: says what the code already says (a name, a type, an obvious call). Delete.
- **Stale**: names code, versions or behaviour that no longer exist. Check with grep or git log before calling it stale. Delete.
- **Excuse**: explains away a workaround, a type override, a test that depends on a quirk of the test DOM, a disabled check, an order dependency. Delete, and file one GitHub issue per workaround (search open issues first; use the `mcp__github__*` tools, not `gh`; end the body with "_Written by Claude Code._"). The issue states where the code is, why it is a workaround and a concrete fix.
- **Decision record**: a non-obvious reason the next person would otherwise undo: a browser or API quirk, a measured prompt result, a security or privacy choice, a limit with its source. Move the reason into the ADR for its topic in `docs/adr/` (append a bullet; create the next numbered ADR only for a new topic), then delete the comment. Keep the facts exact (versions, numbers, names). Link the issue if it is also an excuse.

When unsure between decision record and tautology, ask whether a competent reader would change the code wrongly without it. If yes, it is a decision record.

## 3. Delete without changing behaviour

- Delete the comment and its now-empty lines; leave code untouched.
- A block that held only a comment (`catch {}` or `() => {}`) now fails `no-empty`/`no-empty-function`: make the intent explicit in code (for example `await Promise.allSettled([promise])` for a failure that is fine to ignore), never put a comment back.
- In `.js`/`.mjs` JSDoc, delete the prose and keep the type tags.
- `eslint.config.js` explains each rule exception in a comment (AGENTS.md); move those reasons into an ADR only when asked, and update AGENTS.md in the same change.

## 4. Shrink the ratchet and check

```sh
npx prettier --write <changed files>
npx eslint . --prune-suppressions
npm run check
```

`--prune-suppressions` lowers the counts in `eslint-suppressions.json`; never raise a count or add a file to it. Changes to `eslint.config.js` need the `oracle-change` label on the pull request.

## 5. Report

List the counts per category, the issues filed (links), the ADRs touched and the lines removed (`git diff --shortstat`).
