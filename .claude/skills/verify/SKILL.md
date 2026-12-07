---
name: verify
description: How to run the built Voran extension in a real browser to verify changes (options page, background, content script).
---

# Verify Voran in a real browser

1. `npm run build` (outputs `dist/chrome`, `dist/firefox`).
2. Install Playwright outside the repo (for example `npm i playwright@1` in a scratch dir). Cached browsers are in `~/Library/Caches/ms-playwright`.
3. Launch Chromium with the extension. Extensions need a persistent context and `channel: 'chromium'`; headless works:

```js
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'voran-')), {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const id = new URL(sw.url()).host;
await page.goto(`chrome-extension://${id}/options.html`);
```

## Gotchas

- The Playwright MCP browser refuses `file://` URLs, and serving `dist/` over a local HTTP server was refused by the auto-mode classifier. Driving `chrome-extension://` pages from a Node script works.
- Wait until `#provider` is enabled before interacting: fields stay disabled until the stored settings load.
- Read storage from the page with `page.evaluate(() => chrome.storage.local.get(null))`.
- `ctx.route('https://api.anthropic.com/**', …)` intercepts the options page's API fetches, so you can fake 200, 401 or 429 responses. A fake key against the real API gives a free 401.
- The required host permissions cannot be revoked in Chrome, so the "Allow access" path needs Firefox (`npm run start:firefox`, then `about:addons`).
