# AGENTS.md

Voran: Chrome + Firefox extension (Manifest V3, TypeScript, no framework, one source) that corrects selected text with Claude, OpenAI or OpenRouter and shows an inline word diff.

- [README.md](README.md): usage, development, releasing, known limitations.
- [TESTING.md](TESTING.md): browser check (`verify` skill), e2e smoke test, manual checklist.
- [ARCHITECTURE.md](ARCHITECTURE.md): design decisions not evident from the code (message flow, API key, providers, tools, cache, modal, replace, options).

## Commands

```sh
npm run build          # esbuild -> dist/chrome, dist/firefox
npm run build:release  # minified, no sourcemaps (what releases ship)
npm run check          # typecheck + lint + format:check + tests with coverage thresholds
npx vitest run tests/diff.test.ts   # one file; -t "name" for one test
node eval/run.mjs --fake perfect    # free eval self-check (must score 100%)
```

Setup: `mise install`, then `npm ci`. Keep the `iconv-lite` override until `web-ext`'s dependencies stop pinning 0.6: `npm ci` fails in the Claude Code sandbox without it.

## Conventions

- `background.ts`, `content.ts`, `options.ts` only wire `chrome.*` into `fixhandler.ts`/`flow.ts`/`optionspage.ts`; untested, excluded from coverage. Put new logic in testable modules.
- Tests: lint enforces Testing Library. Modal queries: `within(shadowRoot())`. Nodes no role query reaches (Range text nodes, `<voran-root>` host): use or extend the helpers in `tests/helpers.ts`. If a role query fails, add an accessible role/label in `src/`, not a class selector.
- PR descriptions: fill in `.github/pull_request_template.md`.
- PRs that delete files in `tests/` or `e2e/`, or change CI, vitest, ESLint, tsconfig, `.puppeteerrc.js` or `.claude/settings.json`, need the `oracle-change` label, or CI's `oracle-guard` job fails.

## Boundaries (never without an explicit request)

- Production and shared resources are off-limits: the live store listings (Chrome Web Store, AMO), the release pipeline, and GitHub repository settings, secrets and branch protection. Work stays in your own checkout or worktree.
- No publishing: never upload to the Chrome Web Store or addons.mozilla.org, never create tags or GitHub releases, never bump the version (`npm version`; it lives only in `package.json`): a new version merged to `main` publishes a release.
- No calls to the live provider APIs (Anthropic, OpenAI, OpenRouter): unit tests mock `fetch`, the e2e run uses an API proxy. `node eval/run.mjs` without `--fake` calls them and spends real money.

## Parallel agents

One checkout per agent: `claude --worktree <name>` or `git worktree add ../voran-<task> -b <branch>`, then `npm ci` there.
