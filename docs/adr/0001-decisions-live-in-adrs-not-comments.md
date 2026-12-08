# 1. Decisions live in ADRs, not code comments

Date: 2026-12-08. Status: accepted.

## Context

The code carried about 260 comments. Some repeated the code, some had gone stale, some excused a workaround, and many recorded why the code is the way it is. Comments that explain a workaround make the workaround look settled, so agents copy it; comments that record a decision are scattered over the files they touch and are not read together.

## Decision

- Code carries no comments. The `voran/no-comments` lint rule (`eslint-rules/no-comments.js`) enforces it for every file ESLint lints.
- Allowed: ESLint directives (`eslint-disable-next-line rule -- reason`), `/// <reference>`, and JSDoc type tags (`@type`, `@param`, `@returns`, `@typedef`, `@property`, `@template`, `@import`) in `.js`/`.mjs` files, which `checkJs` reads as types. A JSDoc block in those files may hold only tags, no prose.
- A non-obvious decision goes into an ADR in `docs/adr/`. A workaround gets a GitHub issue instead of a comment.
- Ratchet: comments that existed when the rule arrived are listed in `eslint-suppressions.json` (ESLint bulk suppressions). A file may not gain comments; when one is deleted, `npm run lint` fails until `npx eslint --prune-suppressions` shrinks the file, so the count only goes down.
- The `/delete-comments` skill (`.claude/skills/delete-comments/`) repeats the sorting: tautology and stale comments are deleted, excuses become issues, decision records move here.

## Consequences

The reason behind a line is no longer next to it: search `docs/adr/` for the file or symbol name. `eslint.config.js` still explains each rule exception in a comment (see the suppressions file); moving those reasons is a separate change.
