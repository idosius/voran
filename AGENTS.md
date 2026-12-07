# AGENTS.md

Voran: Chrome + Firefox extension (Manifest V3, TypeScript, no framework, one source). Select text, right-click **Fix text with Voran**, Claude Haiku (`claude-haiku-5-5`) or OpenAI (`gpt-6-luna`, chosen in options) returns a correction shown as an inline word diff; apply (button/Enter) replaces the selection, Cancel/Esc/click outside discards. Usage, manual test checklist, known limitations: `README.md`.

## Commands

```sh
npm run build          # esbuild -> dist/chrome, dist/firefox
npm run watch          # rebuild on change (manifest.json, options.html copied only at start)
npm run start:firefox  # web-ext run with dist/firefox, auto-reload
npm run lint:firefox   # web-ext lint (build first)
npm run check          # typecheck + lint (--max-warnings 0) + format:check + test (with coverage)
npx vitest run tests/diff.test.ts   # one file; -t "name" for one test
node eval/run.mjs --fake perfect    # free eval self-check (must fail)
ANTHROPIC_API_KEY=... node eval/run.mjs --label NAME  # eval vs eval/results/baseline.json; --provider openai needs OPENAI_API_KEY too (judge stays Claude)
```

Node: users need >= 22 (`engines`); development and CI use Node 26.5.0 from `mise.toml`, and CI also runs on Node 22. npm ^11.17 is enforced by `devEngines` (`EBADDEVENGINES` otherwise). Setup: `mise install`, then `npm ci`. `npm ci` works inside the Claude Code sandbox; the `iconv-lite` override exists because 0.6.3 ships a `.idea/` folder the sandbox may not delete (drop it once `web-ext`'s dependencies stop pinning 0.6). After rebuild, reload the extension (`chrome://extensions` / `about:debugging`) and the tab. Commits: Conventional Commits (`type(scope)!: subject`).

## Architecture

Three esbuild IIFE bundles (`background`, `content`, `options`) per browser. `build.mjs` derives the Firefox manifest (event page `background.scripts`, gecko id `voran@voran`, no `minimum_chrome_version`). Plain promise-based `chrome.*`, no polyfill. Bundles talk only via `chrome.runtime` messages typed in `src/messages.ts` and validated with its Zod schemas.

Flow: menu click (`background.ts`) -> `voran:start` to the clicked frame (injects `content.js` into old tabs) -> `runCorrection` (`flow.ts`) shows "Checking…" pill, sends `voran:fix` -> `createFixHandler` (`fixhandler.ts`) reads key/provider/language from `chrome.storage.local`, calls `fixText` (`correction.ts`) -> `modal.ts` shows diff -> on `'apply'`, `replace.ts` replaces the text.

- **API key** lives only in extension pages (background script; the options page for **Test key**), never in web page context. Host permissions: only the Anthropic and OpenAI APIs (`origin` in `providers.ts`). Users can withhold them, so `fixhandler.ts` calls `requireApiAccess` (`permissions.ts`) right before an API request (not for cached/letterless text); the options page shows a grant button while access is missing. One stored key per provider (`STORAGE_KEYS_API_KEY`); `fixText` rejects the other provider's key prefix (`keyOwner`: `sk-ant-` vs `sk-`).
- **Providers**: `correction.ts` is provider-neutral (prompt, tools, retry, deadline, `fromSegments`, `hasLetters`, `CorrectionError`). `claude.ts` (Messages API) and `openai.ts` (Responses API, `store: false`, `strict: false` tools) are `ProviderAdapter`s that build the request and parse a `Reply`. `providers.ts`: ids, names, hosts, key links. `MODELS` (`constants.ts`) per provider.
- **Tools, no free-text parsing**: model calls `submit_correction` (ordered `segments`: `{text}` or `{original, fixed, reason}`; `fixed` = joined segments) or `confirm_correct`. `tool_choice: auto` (forced calls disable thinking); one retry on plain text or bad arguments, then plain text = correct; one 60 s deadline for both. Segment types and Zod Mini schemas in `messages.ts`; `buildTools` (`correction.ts`) generates the tool JSON Schema from them (pinned in `tests/messages.test.ts`).
- **Cache** (`cache.ts`): last 50 results in `chrome.storage.session`, keyed by SHA-256 of model + settings + text; applied corrections stored as correct; concurrent identical requests merged. `claude.ts` marks tools + system prompt cacheable. Letterless text skips the API.
- **Modal** (`modal.ts`): shadow root under `<voran-root>`; native `<dialog>` via `showModal()`, `closedby="any"` with pointer fallback, all closes go through its `close` event. Pill, checkmark, toast are `popover="manual"`, announced via `ariaNotify()` or live-region fallback. Tooltip inside dialog; first Esc closes it. Page/model text only via `textContent`. `diff.ts` is the fallback diff when no segments.
- **Replace** (`replace.ts`): selection captured at `contextmenu`; input/textarea, contenteditable (keeps undo), else clipboard (also if text changed while dialog open).
- **Options**: `languages.ts` (language list, `normalizeSettings`), `combobox.ts`, `optionspage.ts` (`attachOptions`), `options.html`; autosave, silent on success (`role="alert"` status only for errors). Fieldsets: AI service (provider, key with show toggle and **Test key**, access) then Languages. Test key: `checkApiKey` (`keycheck.ts`) fetches `GET /v1/models/{model}` from the options page (free; validates key, provider, model access, not credit); asks for host access first, inside the click. Text language is required, no default and no auto-detect: unset or unknown gives `language: undefined`, and `fixhandler.ts` answers "No text language set." with `needsOptions`. API key and text language are `required`: an empty one gets a calm blue outline and a "(required)" mark, and turns red (`aria-invalid` + error below it, via `aria-describedby`) only after the user changed it (`edited`). Unknown language text is always flagged. An empty or unknown language field is never saved (`#languageError`/`#reasonLanguageError`); an emptied key is removed (`#keyError`). Storage keys, menu id: `constants.ts`.

## Conventions

- ESLint enables every rule (exceptions with reasons in `eslint.config.js`): explicit return types, no non-null assertions, `strict-boolean-expressions`, no `console`, no `innerHTML`/`outerHTML`/`insertAdjacentHTML` (use `createElement`/`textContent`).
- tsconfig maximally strict: `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly` (no enums/namespaces/parameter properties), `verbatimModuleSyntax` (`import type`), `isolatedDeclarations` (explicit exported types, incl. defaulted params). `tsconfig.node.json` (build/config files) drops `isolatedDeclarations` and keeps `skipLibCheck`.
- Prettier: single quotes, width 100, trailing commas.
- `background.ts`, `content.ts`, `options.ts` only wire `chrome.*` into `fixhandler.ts`/`flow.ts`/`optionspage.ts`; untested, excluded from coverage. Put new logic in testable modules: coverage thresholds 90% lines/functions/statements, 85% branches (happy-dom, mocked `fetch`).
- happy-dom lacks top layer, popovers, Esc close requests; `tests/setup.ts` shims the last two.
- **Tests always use Testing Library**: query by role/text/label (`screen`, `within`; modal: `within(shadowRoot())`), `user-event`, jest-dom matchers. **Never** `querySelector*`, `getElementsBy*`, `firstChild`, `closest` or other raw DOM traversal. For unreachable nodes (Range text nodes, `<voran-root>` host) use or extend `textNodeOf`/`hosts` in `tests/helpers.ts` (also `memoryStorage`, `fakePermissions`, `mountOptionsPage`). If a role query fails, add an accessible role/label in `src/`, not a class selector.

## Boundaries (never without an explicit request)

- No publishing: never upload to the Chrome Web Store or addons.mozilla.org, never create tags or GitHub releases.
- No pushes to `main`, no force-push, no branch deletion, no changes to GitHub settings, secrets or branch protection. `.claude/hooks/guard-git-push.sh` (PreToolUse) blocks these pushes.
- Secrets: never read, print or commit `.env*`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or any API key. Tests mock `fetch`; never call the live Anthropic/OpenAI APIs from tests.
- Paid API calls: `node eval/run.mjs` without `--fake` spends real money on live APIs; run it only when asked.
- Oracle: never weaken tests to get green (no `.skip`/`.only`, deleted tests, lowered coverage thresholds, relaxed ESLint/tsconfig rules). `.github/workflows/` is write-protected for agents (file tools and sandboxed Bash); CI's `oracle-guard` job fails PRs that touch these without the `oracle-change` label.

## Parallel agents

One checkout per agent: `claude --worktree <name>` or `git worktree add ../voran-<task> -b <branch>`, then `npm ci` there. `.worktreeinclude` lists the untracked files a new worktree copies (`.env`, `.claude/settings.local.json`). Each worktree builds its own `dist/`.

## Pull requests

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run check`, `npm run build`, `npm run lint:firefox` on every PR, on Node 26.5.0 and Node 22. Fill in `.github/pull_request_template.md` with the exact commands run and their results.
