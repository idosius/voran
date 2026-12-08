# 9. Tests, e2e smoke test and eval

Date: 2026-12-08. Status: accepted. Files: `tests/`, `e2e/`, `eval/run.mjs`, `vitest.config.ts`, `.puppeteerrc.js`.

## Unit tests

- Tests never reach the live APIs: `tests/setup.ts` stubs the global `fetch` to fail, so code that falls back to it fails instead of spending money; tests pass a mocked fetch. The stub is set before every test, because `vi.unstubAllGlobals()` also removes it.
- happy-dom lacks the Popover API; the top layer has no visible effect in a test DOM, so showing and hiding only need to exist. Its `showModal()` only sets `open`; browsers turn an Escape keydown nobody cancelled into a close request (a cancelable `cancel` event, then `close()`), which the setup shims. Focus is always inside an open modal, so the dialog is on the event's path.
- `expect.requireAssertions`: a test in which no expect ran fails, such as a loop over an empty list.
- Interfaces such as the storage, permissions and messaging subsets exist so tests can pass fakes.
- user-event cannot start an IME composition, so tests dispatch the event the browser would.

## e2e smoke test

- The release build in real Chrome against a mocked API, separate from the unit tests so `npm run check` needs no browsers. Chrome only: Firefox 161 lets no WebDriver (BiDi or geckodriver) script extension pages.
- An HTTP proxy sends `api.anthropic.com` to the mock and serves the test page; it also catches fetches from the service worker, which page-level interception would miss in some browsers. It is the only host let through: every other HTTPS host is refused, so the test never reaches a real API. The API host gets a fresh self-signed certificate per run.
- Browsers are installed by `npm run browsers:e2e`, not `npm ci`, into a cache inside the repository (writable in the Claude Code sandbox, cached by CI).

## Eval

`eval/run.mjs` grades a case like this: each edit is matched with the planted mistake it overlaps; an edit that turns the mistake into an accepted fix from `cases.json` counts as caught; any other edit is shown to a judge model (always Claude, so a real run needs an Anthropic key), which calls it a valid fix, an unneeded change or harmful. A case passes when every planted mistake is caught and no edit is unneeded or harmful. `--fake perfect` must score 100 %, `--fake lazy` about 0 %. Prices are dollars per million tokens (cache writes 1.25x input, reads 0.1x); OpenAI model ids may carry a snapshot suffix, so prices match by prefix.

## e2e details

- Corrections are started with a `voran:start` message from the options page (which has `chrome.tabs`), resent until the content script has loaded. The textarea is found with a CSS selector, not `::-p-aria`: an ARIA query turns on Chrome's accessibility tree for the page, and the correction then started about 60 s late.
- Release builds close the shadow root, so the test sees that the dialog is open from the focused `<voran-root>` host.
- Queued mock replies answer corrections only, so another endpoint (such as the key check's `GET /v1/models`) neither uses one up nor counts. The test page is reached over loopback, which browsers send past the proxy.
- The service worker validates replies with Zod and makes the API request, so CSP or eval failures there show up as console errors, CSP log entries or uncaught exceptions, which the test collects. In CI Chrome's own output goes to the job log, so a crash at startup says why.
