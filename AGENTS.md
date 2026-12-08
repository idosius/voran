# AGENTS.md

Voran: Chrome + Firefox extension (Manifest V3, TypeScript, no framework, one source). Select text, right-click **Fix text with Voran**, Claude or OpenAI (chosen in options, models in `MODELS`, `constants.ts`) returns a correction shown as an inline word diff; apply (button/Enter) replaces the selection, Cancel/Esc/click outside discards. Usage and known limitations: `README.md`. Browser check (`verify` skill) and manual checklist: `TESTING.md`.

## Commands

```sh
npm run build          # esbuild -> dist/chrome, dist/firefox
npm run build:release  # minified, no sourcemaps (what releases ship)
npm run watch          # rebuild on change (manifest.json, options.html copied only at start)
npm run start:firefox  # web-ext run with dist/firefox, auto-reload
npm run lint:firefox   # web-ext lint --self-hosted (build first)
npm run check          # typecheck + lint (--max-warnings 0) + format:check + test (with coverage)
npx vitest run tests/diff.test.ts   # one file; -t "name" for one test
node eval/run.mjs --fake perfect    # free eval self-check (must fail)
ANTHROPIC_API_KEY=... node eval/run.mjs --label NAME  # eval vs eval/results/baseline.json; --provider openai needs OPENAI_API_KEY too (judge stays Claude)
```

Setup: `mise install`, then `npm ci` (versions: `mise.toml`, `engines`/`devEngines` in `package.json`). `npm ci` works inside the Claude Code sandbox; the `iconv-lite` override exists because 0.6.3 ships a `.idea/` folder the sandbox may not delete (drop it once `web-ext`'s dependencies stop pinning 0.6). After rebuild, reload the extension (`chrome://extensions` / `about:debugging`) and the tab. Commits: Conventional Commits (`type(scope)!: subject`). PR descriptions: fill in `.github/pull_request_template.md`.

## Architecture

Three esbuild IIFE bundles (`background`, `content`, `options`) per browser; `build.mjs` derives the Firefox manifest. Plain promise-based `chrome.*`, no polyfill. Bundles talk only via `chrome.runtime` messages typed in `src/messages.ts` and validated with its Zod schemas.

Flow: menu click (`background.ts`) -> `voran:start` to the clicked frame (injects `content.js` into old tabs) -> `runCorrection` (`flow.ts`) shows "Checking…" pill, sends `voran:fix` -> `createFixHandler` (`fixhandler.ts`) reads key/provider/language from `chrome.storage.local`, calls `fixText` (`correction.ts`) -> `modal.ts` shows diff -> on `'apply'`, `replace.ts` replaces the text.

- **API key** lives only in extension pages (background script; the options page for **Test key**), never in web page context. Host permissions: only the Anthropic and OpenAI APIs (`origin` in `providers.ts`). Users can withhold them, so `fixhandler.ts` calls `requireApiAccess` (`permissions.ts`) right before an API request (not for cached/letterless text). One stored key per provider; `fixText` rejects the other provider's key (`keyOwner`).
- **Providers**: `correction.ts` is provider-neutral (prompt, tools, retry, deadline). `claude.ts` (Messages API) and `openai.ts` (Responses API, `store: false`, `strict: false` tools) are `ProviderAdapter`s that build the request and parse a `Reply`. Provider ids, hosts, key links: `providers.ts`.
- **Tools, no free-text parsing**: model first names the mistakes in plain text (ignored), then calls `submit_correction` (ordered `segments`: `{text}` or `{original, fixed, reason}`; `fixed` = joined segments; no correction = already correct). No separate "correct" tool: Haiku took it as a shortcut and passed garbled words. `tool_choice: auto` (forced calls disable thinking); one retry on plain text or bad arguments, with the tool call forced (`any`/`required`; plain text never means correct); one 60 s deadline for both. Prompt-injection guards in `fromSegments`: unchanged text comes from the input, a correction must line up with input text, a reply whose corrections add much text (each or in total) or bidi controls is rejected (`assertPlausible`), reasons are cut (`clipReason`); the user approves every change. `buildTools` (`correction.ts`) generates the tool JSON Schema from the Zod Mini schemas in `messages.ts` (pinned in `tests/messages.test.ts`).
- **Cache** (`cache.ts`): last 50 results in `chrome.storage.session`, keyed by SHA-256 of model + settings + text; applied corrections stored as correct; concurrent identical requests merged. Letterless text skips the API. Separately, `claude.ts` marks tools + system prompt for prompt caching.
- **Modal** (`modal.ts`): shadow root under `<voran-root>`, closed in release builds (`VORAN_RELEASE`, defined by `build.mjs` and `vitest.config.ts`) so pages cannot read or click it, open in dev builds and tests; native `<dialog>` via `showModal()`, `closedby="any"` with pointer fallback, all closes go through its `close` event. Pill, checkmark, toast are `popover="manual"`, announced via `ariaNotify()` or live-region fallback. Page/model text only via `textContent`. `diff.ts` is the fallback diff when no segments.
- **Replace** (`replace.ts`): selection captured at `contextmenu`; input/textarea, contenteditable (keeps undo), else clipboard (also if text changed while dialog open).
- **Options** (`optionspage.ts`, `languages.ts`, `combobox.ts`, `options.html`): autosave, silent on success (`role="alert"` status only for errors). **Test key** (`keycheck.ts`) fetches the free `GET /v1/models/{model}` (validates key and model access, not credit), asking for host access first, inside the click. Text language is required, no default, no auto-detect: unset or unknown makes `fixhandler.ts` answer "No text language set." with `needsOptions`. Required fields show errors only after the user edited them; an empty or unknown language is never saved, an emptied key is removed.

## Conventions

- ESLint enables every rule (`all` configs; exceptions with reasons in `eslint.config.js`).
- tsconfig maximally strict (`tsconfig.json`; `tsconfig.node.json` for build/config files); no enums/namespaces/parameter properties (`erasableSyntaxOnly`).
- `background.ts`, `content.ts`, `options.ts` only wire `chrome.*` into `fixhandler.ts`/`flow.ts`/`optionspage.ts`; untested, excluded from coverage. Put new logic in testable modules (coverage thresholds in `vitest.config.ts`; happy-dom, mocked `fetch`).
- happy-dom lacks top layer, popovers, Esc close requests; `tests/setup.ts` shims the last two.
- Tests: lint enforces Testing Library. Modal queries: `within(shadowRoot())`. Nodes no role query reaches (Range text nodes, `<voran-root>` host): use or extend `textNodeOf`/`hosts` in `tests/helpers.ts` (also `memoryStorage`, `fakePermissions`, `mountOptionsPage`). If a role query fails, add an accessible role/label in `src/`, not a class selector.

## Boundaries (never without an explicit request)

- No publishing: never upload to the Chrome Web Store or addons.mozilla.org, never create tags or GitHub releases.
- Releases: `.github/workflows/release.yml` tags, signs on AMO (unlisted) and publishes when a push to `main` carries a version with no `v<version>` tag yet. The version lives only in `package.json` (`build.mjs` injects it into the manifests); never bump it (`npm version`) unless asked to prepare a release.
- No changes to GitHub settings, secrets or branch protection.
- Paid API calls: `node eval/run.mjs` without `--fake` spends real money on live APIs; run it only when asked.

## Parallel agents

One checkout per agent: `claude --worktree <name>` or `git worktree add ../voran-<task> -b <branch>`, then `npm ci` there (`.worktreeinclude` lists the untracked files a new worktree copies). Each worktree builds its own `dist/`.
