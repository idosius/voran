# Testing

Voran is tested in three ways: unit tests, an automated browser check, and a manual checklist for what the first two can't reach.

## Unit tests

Run `npm run check` (typecheck, lint, format check and tests with coverage) before every pull request.

`tests/` covers the diff, the Anthropic, OpenAI and OpenRouter requests and their errors (with a mocked `fetch`), the cache, the dialog (including that page and model text is never parsed as HTML), selection capture and replacement, permissions, settings and the language picker. `background.ts`, `content.ts` and `options.ts` only wire these together; they're excluded from coverage and tested in a browser.

## Browser check

The `verify` skill (`.claude/skills/verify/`) builds the extension, loads it into headless Chromium with Playwright and drives a correction end to end against a mocked API: options page, diff dialog, apply, cache and error paths. It runs in Chromium only.

## Smoke test (CI)

`e2e/` loads the release build (`npm run build:release`) into Chrome for Testing with Puppeteer and runs three independent scenarios, each with a fresh browser profile and mock API: settings typed on the options page are saved, a correction is applied with Enter, and Escape keeps the text and a repeat comes from the cache. Each also checks that the options page opens by itself on install and that neither the pages nor the background service worker log a CSP or `eval` error. CI runs it for every pull request, so Dependabot bumps that break the extension at runtime fail there; `release.yml` runs it again before signing.

- The release build closes the dialog's shadow root, so the test checks outcomes (the textarea, the API requests, storage) and drives the dialog with the keyboard instead of reading it.
- The API is never reached: an HTTP proxy (`e2e/mockapi.ts`) sends `api.anthropic.com` to a local mock with a self-signed certificate that Chrome is told to accept, and refuses every other HTTPS host. It also serves the test page.
- The context menu can't be clicked, so the test sends `voran:start` to the tab from the options page, as `background.ts` does.
- The test page is queried with CSS selectors, not Puppeteer's `::-p-aria(...)`: an ARIA query turns on Chrome's accessibility tree for the page, and corrections there then started about 60 s late.

Run it locally:

```sh
npm run build:release
npm run test:e2e                     # first installs Chrome for Testing into .cache/puppeteer if missing
npm run test:e2e -- -t "Escape"      # one scenario
```

On failure, screenshots and console errors go to `e2e-results/`. Run `test:e2e` outside the Claude Code sandbox: Chrome can't start there and local ports are blocked (`listen EPERM`). `browsers:e2e` alone works inside it if `storage.googleapis.com` is allowed for the command (`NODE_USE_ENV_PROXY` sends Puppeteer's download through the sandbox proxy).

Chrome only: Firefox 161 treats extension pages as privileged, and neither WebDriver BiDi (Puppeteer) nor geckodriver (Selenium) may navigate to them or run scripts there, so a test cannot seed settings or start a correction. Firefox is covered by `npm run lint:firefox` and the manual checklist.

## Manual checklist

Run this in Chrome and Firefox before a release, and for any change to the dialog, replacement, options or permissions.

Make an HTML file with a `<textarea>`, an `<input>`, a `<div contenteditable>` and a `<p>`. Open it in both browsers and try text with mistakes, such as:

> Ich habe gestern ein Buch gelesen, das war sehr interessant gewesen. Die Kinder spielt im Garten.

- [ ] Menu item appears only when text is selected.
- [ ] Dialog shows an inline diff (struck-through removals, highlighted additions). Hovering or focusing a correction shows its reason in a tooltip; no bullet list.
- [ ] Textarea, input, contenteditable: text is replaced after **Apply correction** or Enter; **Cancel**, Esc and a click outside leave it unchanged. In contenteditable and textarea, Ctrl/Cmd+Z restores the original.
- [ ] `<p>`: corrected text is on the clipboard and a toast appears.
- [ ] Already-correct text: no dialog, green checkmark over the text, nothing changes.
- [ ] Wrong API key: error shown, nothing changes.
- [ ] OpenAI: select OpenAI in the options (the key field shows the OpenAI key, empty at first), enter an OpenAI key, correct text in a textarea and in contenteditable. A server error names OpenAI. Switching back to Anthropic shows the Anthropic key again and corrections go to Claude.
- [ ] Paste a key, then switch provider right away: the key is kept under the provider it was typed for.
- [ ] An Anthropic key in the OpenAI field (or the reverse): error, no request sent.
- [ ] No API key: error with an **Open options** button.
- [ ] Selection over 8000 characters: error, no request sent.
- [ ] Selection inside an iframe works.
- [ ] Options: typing "deu" or "espa" filters the language list; unknown text then leaving the field shows an error and saves nothing; changes save automatically, with no "Saved" message, and survive reloading the options page.
- [ ] Options: the eye button shows and hides the key. **Test key** with a good key shows "✓ Your Anthropic key works."; with a wrong key, an explanation; with the other provider's key, "This is an OpenAI key…" and no request is sent. The result clears when you edit the key or switch provider.
- [ ] Required fields: on a fresh profile the API key and text language fields are empty, marked "(required)" and outlined in blue, with no error. Clearing a set language shows "Choose the language you write in." in red and keeps the old one. Clearing the key shows "Paste your Anthropic API key." in red, which goes away as soon as you type. Correcting without a language shows "No text language set." with an **Open options** button. With language = Spanish and explanations = Same as text, Spanish text is corrected with Spanish reasons.
- [ ] Page dialogs: add a `<dialog>` holding a `<textarea>` to the test page and open it with `showModal()`. Correcting text in it works: the pill, the Voran dialog and the toast appear above the page dialog, and the Voran dialog takes clicks and keys.
- [ ] Keyboard: Tab stays inside the Voran dialog. After Cancel, Esc or a click outside, focus returns to where it was.
- [ ] Tooltip: the pointer can move from a correction onto its tooltip without it closing. With a tooltip open, the first Esc closes only the tooltip, the second the dialog.
- [ ] Screen reader (VoiceOver, NVDA): "Checking…", "Text is correct" and the toast text are announced.
- [ ] Reduced motion (system setting): the pending spinner turns slowly instead of stopping.
- [ ] Options: typing an API key does not make the browser offer to save a password.
- [ ] Fresh install: the options page opens by itself.
- [ ] Release build (`npm run build:release`): same checks pass, by hand (the dialog's shadow root is closed, so Playwright and the `verify` skill cannot reach it; the smoke test covers only the basic flow); in DevTools, `document.querySelector('voran-root').shadowRoot` is `null`; `dist/` has no `.map` files.
- [ ] API access: revoke "Access your data for api.anthropic.com" in `about:addons` > Voran > Permissions (Firefox). Voran shows an error with an **Open options** button; an already-open options page shows **Allow access to api.anthropic.com** without reloading. Dismissing the prompt shows "Permission was not given."; granting hides the button and corrections work again. Cached text and text without letters still give their normal result while access is revoked.
