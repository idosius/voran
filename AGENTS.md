# AGENTS.md

Voran: Chrome + Firefox extension (Manifest V3, TypeScript, no framework, one source). Select text, right-click **Fix text with Voran**, Claude, OpenAI or OpenRouter (chosen in options, models in `MODELS`, `constants.ts`) returns a correction shown as an inline word diff; apply (button/Enter) replaces the selection, Cancel/Esc/click outside discards. Usage and known limitations: [README.md](README.md). Browser check (`verify` skill) and manual checklist: [TESTING.md](TESTING.md). Design decisions not evident from the code (message flow, API key, providers, tools, cache, modal, replace, options): [ARCHITECTURE.md](ARCHITECTURE.md) and the ADRs in [docs/adr/](docs/adr/).

## Commands

```sh
npm run build          # esbuild -> dist/chrome, dist/firefox
npm run build:release  # minified, no sourcemaps (what releases ship)
npm run watch          # rebuild on change (manifest.json, options.html copied only at start)
npm run start:firefox  # web-ext run with dist/firefox, auto-reload
npm run lint:firefox   # web-ext lint --self-hosted (build first)
npm run check          # typecheck + lint (--max-warnings 0) + format:check + test (with coverage)
npx vitest run tests/diff.test.ts   # one file; -t "name" for one test
npm run test:e2e       # smoke test: release build in Chrome, mocked API (needs build:release, browsers:e2e)
node eval/run.mjs --fake perfect    # free eval self-check (must fail)
ANTHROPIC_API_KEY=... node eval/run.mjs --label NAME  # eval vs eval/results/baseline.json; --provider openai needs OPENAI_API_KEY too (judge stays Claude)
```

Setup: `mise install`, then `npm ci` (versions: `mise.toml`, `engines`/`devEngines` in `package.json`). `npm ci` works inside the Claude Code sandbox; the `iconv-lite` override exists because 0.6.3 ships a `.idea/` folder the sandbox may not delete (drop it once `web-ext`'s dependencies stop pinning 0.6). After rebuild, reload the extension (`chrome://extensions` / `about:debugging`) and the tab. Commits: Conventional Commits (`type(scope)!: subject`). PR descriptions: fill in `.github/pull_request_template.md`.

## Conventions

- ESLint enables every rule (`all` configs; exceptions with reasons in `eslint.config.js`).
- No code comments (`voran/no-comments`, `eslint-rules/no-comments.js`): record a non-obvious decision in an ADR in `docs/adr/`, file an issue for a workaround. Pre-existing comments are counted in `eslint-suppressions.json`; after deleting some, run `npx eslint . --prune-suppressions`. `/delete-comments` skill repeats the cleanup.
- tsconfig maximally strict (`tsconfig.json`; `tsconfig.node.json` for build/config files); no enums/namespaces/parameter properties (`erasableSyntaxOnly`).
- `background.ts`, `content.ts`, `options.ts` only wire `chrome.*` into `fixhandler.ts`/`flow.ts`/`optionspage.ts`; untested, excluded from coverage. Put new logic in testable modules (coverage thresholds in `vitest.config.ts`; happy-dom, mocked `fetch`).
- happy-dom lacks top layer, popovers, Esc close requests; `tests/setup.ts` shims the last two.
- Tests: lint enforces Testing Library. Modal queries: `within(shadowRoot())`. Nodes no role query reaches (Range text nodes, `<voran-root>` host): use or extend `textNodeOf`/`hosts` in `tests/helpers.ts` (also `memoryStorage`, `fakePermissions`, `mountOptionsPage`). If a role query fails, add an accessible role/label in `src/`, not a class selector.

## Boundaries (never without an explicit request)

- Production and shared resources are off-limits: the live store listings (Chrome Web Store, AMO), the release pipeline, GitHub repository settings and secrets, and the live provider APIs (Anthropic, OpenAI, OpenRouter). Work stays in this checkout, with mocked `fetch` in unit tests and an API proxy in the e2e run.
- No publishing: never upload to the Chrome Web Store or addons.mozilla.org, never create tags or GitHub releases.
- Releases: `.github/workflows/release.yml` tags, signs on AMO (unlisted) and publishes when a push to `main` carries a version with no `v<version>` tag yet. The version lives only in `package.json` (`build.mjs` injects it into the manifests); never bump it (`npm version`) unless asked to prepare a release.
- No changes to GitHub settings, secrets or branch protection.
- Paid API calls: `node eval/run.mjs` without `--fake` spends real money on live APIs; run it only when asked.

## Parallel agents

One checkout per agent: `claude --worktree <name>` or `git worktree add ../voran-<task> -b <branch>`, then `npm ci` there (`.worktreeinclude` lists the untracked files a new worktree copies). Each worktree builds its own `dist/`.
