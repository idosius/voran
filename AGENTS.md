# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Voran is a Chrome and Firefox extension (Manifest V3, TypeScript, no framework, one source for both). The user selects text, right-clicks **Fix text with Voran**, and Claude Haiku (`claude-haiku-5-5`) or, if chosen in the options, OpenAI (`gpt-6-luna`) returns a corrected version. A dialog shows an inline word diff, and applying it (button or Enter) replaces the selection; Cancel, Esc or a click outside discards it. See `README.md` for the usage table, manual test checklist and known limitations.

## Commands

```sh
npm run build          # esbuild -> dist/chrome and dist/firefox (load dist/chrome unpacked in chrome://extensions)
npm run watch          # rebuild on change; static files (manifest.json, options.html) copied only at start
npm run lint:firefox   # web-ext lint on dist/firefox (build first)
npm run start:firefox  # web-ext run: fresh Firefox profile with dist/firefox loaded, auto-reload
npm run typecheck      # tsc for src+tests (tsconfig.json) and build/config files (tsconfig.node.json)
npm run lint           # eslint, --max-warnings 0
npm run format         # prettier --write (format:check to verify)
npm test               # vitest run --coverage (happy-dom, coverage thresholds enforced)
npm run check          # typecheck + lint + format:check + test
npx vitest run tests/diff.test.ts            # single test file
npx vitest run -t "name substring"           # single test by name
node eval/run.mjs --fake perfect             # free self-check of the model eval (lazy: must fail)
ANTHROPIC_API_KEY=... node eval/run.mjs --label NAME  # model eval (eval/cases.json); compares to eval/results/baseline.json
OPENAI_API_KEY=... ANTHROPIC_API_KEY=... node eval/run.mjs --provider openai --label NAME  # eval OpenAI (judge stays Claude)
```

Commits use Conventional Commits (`type(scope)!: subject`).

Node >= 22. After a rebuild, reload the extension on `chrome://extensions` (or `about:debugging` in Firefox) and reload the tested tab.

## Architecture

Three separate esbuild IIFE bundles (`background`, `content`, `options`), each entry in `src/`, built once per browser. `build.mjs` derives the Firefox manifest from `manifest.json` (`background.scripts` event page instead of `service_worker`, no `minimum_chrome_version`, `browser_specific_settings.gecko` with id `voran@voran`). Code uses plain promise-based `chrome.*`, which Firefox supports; no polyfill. They talk only via `chrome.runtime` messages typed in `src/messages.ts` (type guards like `isBackgroundRequest` validate every incoming message).

Flow: context-menu click in `background.ts` -> `voran:start` to the content script in the clicked frame (injects `content.js` if the tab predates install) -> `content.ts` runs `runCorrection` (`flow.ts`), which shows a "Checking…" pill and sends `voran:fix` -> the background handler (`createFixHandler` in `fixhandler.ts`) reads the API key, provider and language settings from `chrome.storage.local`, calls `fixText` in `correction.ts` -> result returns to `flow.ts` -> `modal.ts` shows the diff (plus the language the model detected in auto mode) -> if the user applies (`modal.closed` resolves `'apply'`), `replace.ts` applies the text.

Key points spanning files:

- API key is read and used only in the background script (service worker in Chrome, event page in Firefox); it must never reach page context. Only `https://api.anthropic.com/*` and `https://api.openai.com/*` are host permissions (`origin` per provider in `providers.ts`). Users can withhold them (Chrome site access, Firefox about:addons), so the fix handler (`fixhandler.ts`) calls `requireApiAccess(permissions, provider)` (`permissions.ts`) right before an API request (not for cached or letterless text) and returns an error with the options action. The options page, opened on install, shows a grant button while access to the selected provider's API is missing.
- Each provider has its own stored key (`STORAGE_KEYS_API_KEY`: `apiKey` for Anthropic, `apiKeyOpenai`); the options page shows one key field for the selected provider. `fixText` refuses a key whose prefix belongs to the other provider (`keyOwner` in `providers.ts`: `sk-ant-` vs other `sk-`).
- `correction.ts` is provider-neutral (prompt, tools, retry, deadline, `fromSegments`, `hasLetters`, `CorrectionError`); `claude.ts` (Messages API) and `openai.ts` (Responses API, `store: false`, `strict: false` tools) are `ProviderAdapter`s that only build the request and read the reply into a `Reply`. `providers.ts` holds provider ids, names, hosts, origins, key links. `MODELS` in `constants.ts` is per provider.
- `correction.ts` asks the model to call a tool (`tool_choice: auto`, since a forced call disables thinking; one retry if it ends its turn in plain text or with unparseable arguments, then plain text counts as correct; one 60 s deadline covers both): `submit_correction` (ordered `segments`: unchanged `{text}` or changed `{original, fixed, reason}`) or `confirm_correct`. No free-text parsing. `fixed` is derived by joining segments. Segment types and guards live in `messages.ts`.
- `cache.ts` keeps the last 50 results in `chrome.storage.session` (keyed by SHA-256 of provider model + settings + text), stores each applied correction as already correct, and merges concurrent identical requests. `claude.ts` marks tools + system prompt as a cacheable prompt prefix (OpenAI caches automatically); `correction.ts` skips the API for text without letters.
- `diff.ts` (uses the `diff` package) is the fallback inline diff when no per-change segments are available.
- `modal.ts` renders in a shadow root under `<voran-root>`. The dialog is a native `<dialog>` opened with `showModal()` (top layer, inert page, focus trap and restore; `closedby="any"` with a pointer fallback for older browsers); every way of closing goes through its `close` event. The pending pill, checkmark and toast are `popover="manual"` so they show above page dialogs, and are announced with `ariaNotify()` or a live-region fallback. The tooltip lives inside the dialog; the first Esc closes it. All page/model text goes in via `textContent`. Tests run on happy-dom, which lacks the top layer, popovers and Esc close requests: `tests/setup.ts` shims the last two.
- `replace.ts` captures the selection at `contextmenu` time and replaces it by target type (input/textarea, contenteditable keeping undo stack, else clipboard fallback; also clipboard if text changed while dialog was open).
- `languages.ts` holds the curated language list and `normalizeSettings`, which validates stored settings; `combobox.ts` + `optionspage.ts` (`attachOptions`) + `options.html` are the options page (settings autosave).
- Storage keys and the menu id are in `constants.ts`.

## Conventions

- ESLint enables every rule (`all` configs of `@eslint/js`, `typescript-eslint`, unicorn, jest-dom, plus all testing-library rules); exceptions and their reasons are in `eslint.config.js`. Notable: explicit function return types, no non-null assertions, `strict-boolean-expressions`, no `console`, and `innerHTML`/`outerHTML`/`insertAdjacentHTML` are errors. Build DOM with `createElement`/`textContent`.
- tsconfig is maximally strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly` — no enums/namespaces/parameter properties, `verbatimModuleSyntax` — use `import type`, `isolatedDeclarations` — exported signatures need explicit types, including defaulted parameters, `skipLibCheck: false`). `tsconfig.node.json` turns off `isolatedDeclarations` (incompatible with `allowJs`) and keeps `skipLibCheck` (happy-dom typings clash with `@types/node`).
- Prettier: single quotes, width 100, trailing commas.
- `background.ts`, `content.ts`, `options.ts` only wire `chrome.*` into `fixhandler.ts`, `flow.ts` and `optionspage.ts` (which take their browser APIs as parameters), are excluded from coverage and tested manually. Everything else in `src/` is covered by `tests/` (mocked `fetch`, happy-dom) with thresholds of 90% lines/functions/statements and 85% branches, so new logic should live in testable modules.
- DOM tests use Testing Library (`@testing-library/dom`, `user-event`, `jest-dom` matchers via `tests/setup.ts`), linted by `eslint-plugin-testing-library` and `eslint-plugin-jest-dom`. For the modal's shadow DOM use `within(shadowRoot())` from `tests/helpers.ts`. `tests/helpers.ts` also has `memoryStorage` and `fakePermissions` fakes and `mountOptionsPage` (the real `options.html` markup). `src/` elements need accessible roles/labels for this to work (the diff is `role="group"`, the backdrop `role="presentation"`).
- **Always** write and change tests with Testing Library: query by role/text/label (`screen`, `within`), interact with `user-event`, assert with jest-dom. **Never** use `querySelector`, `querySelectorAll`, `getElementsBy*`, `firstChild`, `closest` or other raw DOM traversal in tests. For what Testing Library cannot reach (Range text nodes, the `<voran-root>` host) use `textNodeOf`/`hosts` from `tests/helpers.ts`, extending that file rather than inlining raw queries. If a role query fails, add an accessible role/label in `src/` instead of falling back to class selectors.
