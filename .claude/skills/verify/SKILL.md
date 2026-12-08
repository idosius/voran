---
name: verify
description: Run, launch or screenshot the built Voran extension in headless Chromium with Playwright and drive a correction end to end (options page, start message, mocked Anthropic, OpenAI and OpenRouter APIs, diff dialog, apply, cache, error paths).
---

# Verify Voran in a real browser

The surface is the extension running in Chromium: options page, content script dialog, background service worker.

## Setup

```sh
npm run build                                   # dist/chrome
D=$(mktemp -d "${TMPDIR:-/tmp}/voran.XXXX") && (cd "$D" && npm init -y >/dev/null && npm i playwright)   # browsers: npx playwright install chromium if missing
cp .claude/skills/verify/drive.mjs "$D"/ && mkdir -p "$D/shots"
(cd "$D" && node drive.mjs "$OLDPWD/dist/chrome" "$D/shots")
```

`drive.mjs` is a working end-to-end script; edit its steps to reach the code under change. It takes about 15 s and prints one `»` line per step; screenshots land in `shots/` (`1-options-garbage`, `2-diff`, `5-mixed`, `8-garbage-response`, `9-openai`, `9-openrouter`). Expected: step 2 and both step 9 lines end with the corrected text in the textarea, and `CSP/eval lines: 0`.

Steps: 1 options page with garbage storage, then filled through the UI; 2 Anthropic correction applied with Enter; 3 repeat served from the cache (no new API call); 4 malformed `voran:start` messages ignored; 5 mixed model segment rejected; 6 malformed `voran:fix` requests; 7 unknown stored language; 8 garbage background answer; 9 OpenAI and OpenRouter corrections, each mocked in its own reply shape.

Sandbox: the project sandbox allows the npm registry, Playwright's browser download hosts and their caches (`~/.npm`, `~/Library/Caches/ms-playwright`), so setup runs sandboxed. Chromium cannot start inside the macOS sandbox (Mach lookups and its socket directory are denied): run the `node drive.mjs` step with the sandbox disabled.

- macOS `mktemp -d` without a template ignores `$TMPDIR` and writes to `/var/folders/...`, which the sandbox denies: keep the template.
## How it works / gotchas

- `chromium.launchPersistentContext(tmpDir, { channel: 'chromium', headless: true, args: ['--disable-extensions-except=<dist>', '--load-extension=<dist>'] })`. The extension id is the host of the service worker URL (`ctx.serviceWorkers()[0]` or `ctx.waitForEvent('serviceworker')`).
- The API is mocked with `ctx.route('https://api.anthropic.com/**', …)`: this also catches the service worker's fetches. Count the requests to check the cache.
- Test page: `ctx.route('https://voran.test/**')` serving a `<textarea>`; the `<all_urls>` content script loads on it.
- A context-menu click can't be driven. Do what `background.ts` does: from `sw.evaluate`, `chrome.tabs.sendMessage(tab.id, { type: 'voran:start', selectionText }, { frameId: 0 })`. There is no `tabs` permission, so `tabs.query({ url })` returns nothing: send to every tab from `tabs.query({})` and ignore "no receiver".
- The dialog is in an open shadow root: `page.getByRole('dialog', { name: 'Voran' })` reaches it. Enter applies the correction, Escape closes it.
- Seed or break settings with `sw.evaluate(() => chrome.storage.local.set({...}))` (keys: `apiKey`, `apiKeyOpenai`, `language`, `reasonLanguage`, `provider`). The cache lives in `chrome.storage.session` under `fixCache`.
- Send `voran:fix` requests from the options page (`opts.evaluate(() => chrome.runtime.sendMessage(...))`). The service worker can't message itself.
- To fake a bad background answer, add an `onMessage` listener in the service worker that calls `sendResponse` synchronously: it answers before the real async handler.
- Collect `console` events from the service worker and the pages, and grep them for CSP/`unsafe-eval` errors.
- Queued mock replies carry over between steps: give every step its own replies.
- The Playwright MCP browser refuses `file://` URLs, and serving `dist/` over a local HTTP server was refused by the auto-mode classifier. Driving `chrome-extension://` pages from a Node script works.
- On the options page, wait until `#provider` is enabled before interacting: fields stay disabled until the stored settings load.
- `ctx.route` also intercepts the options page's **Test key** fetches, so you can fake 200, 401 or 429 responses. Never send a key to the live provider APIs (see Boundaries in `AGENTS.md`).
- The required host permissions cannot be revoked in Chrome, so the "Allow access" path needs Firefox (`npm run start:firefox`, then `about:addons`).
- `openrouter.ai` is an optional host permission, and `chrome.permissions.request` opens a prompt Playwright can't click. `drive.mjs` therefore loads a temp copy of the build with `optional_host_permissions` moved into `host_permissions`. Run it with `VORAN_NO_PERM_PATCH=1` to load the build as is and see the ungranted path: OpenRouter then fails with "Voran has no access to openrouter.ai" and sends no request.
- Mock OpenAI at `https://api.openai.com/**` with a Responses API body (`status: 'completed'`, `output: [{ type: 'function_call', name, arguments: '<JSON string>' }]`) and OpenRouter at `https://openrouter.ai/**` with a chat completions body (`choices: [{ finish_reason, message: { tool_calls: [{ type: 'function', function: { name, arguments } }] } }]`). Set `provider` and that provider's key (`apiKeyOpenai`, `apiKeyOpenrouter`, prefixes `sk-proj-` and `sk-or-v1-`) in storage.
- Don't call `chrome.runtime.reload()` from the driver: Playwright never sees the restarted service worker (`waitForEvent('serviceworker')` times out). To undo a fake listener, keep it on `globalThis` and `removeListener` it.
