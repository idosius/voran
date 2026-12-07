---
name: verify
description: Run the built Voran extension in headless Chromium with Playwright and drive a correction end to end (options page, start message, mocked API, diff dialog, apply, cache, error paths).
---

# Verify Voran in a real browser

The surface is the extension running in Chromium: options page, content script dialog, background service worker.

## Setup

```sh
npm run build                                   # dist/chrome
D=$(mktemp -d) && (cd "$D" && npm init -y >/dev/null && npm i playwright)   # browsers: npx playwright install chromium if missing
cp .claude/skills/verify/drive.mjs "$D"/ && mkdir -p "$D/shots"
(cd "$D" && node drive.mjs "$OLDPWD/dist/chrome" "$D/shots")
```

`drive.mjs` is a working end-to-end script; edit its steps to reach the code under change.

Sandbox: the project sandbox allows the npm registry, Playwright's browser download hosts and their caches (`~/.npm`, `~/Library/Caches/ms-playwright`), so setup runs sandboxed. Chromium cannot start inside the macOS sandbox (Mach lookups and its socket directory are denied): run the `node drive.mjs` step with the sandbox disabled.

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
- `ctx.route` also intercepts the options page's **Test key** fetches, so you can fake 200, 401 or 429 responses. A fake key against the real API gives a free 401.
- The required host permissions cannot be revoked in Chrome, so the "Allow access" path needs Firefox (`npm run start:firefox`, then `about:addons`).
