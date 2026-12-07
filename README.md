# Voran

**Fix your writing and learn while you do it, one right-click away.** ✨

Writing emails, chat messages or forum posts in a language you're still learning? Voran fixes your spelling and grammar and shows you why. You get better at the language just by writing in it, every day, wherever you already write. No flashcards, no separate app.

Select some text on any page, right-click, and pick **Fix text with Voran**. You'll see exactly what changed: mistakes are struck through and fixes are highlighted. Hover over a fix (or Tab to it) to read a short explanation, in your own language if you like. Over time you'll spot the same mistakes before Voran does.

Happy with the fix? Press **Apply correction** (or Enter) and it replaces your text. Changed your mind? Press Cancel and your text stays as it was. And if there was nothing to fix, you get a little green checkmark instead. Nice work! 🎉

Works in Chrome, Firefox and other Chromium browsers like Edge, Brave, Opera and Vivaldi, powered by Claude Haiku (or OpenAI's GPT-6 Luna, if that's more your style).

![Voran dialog correcting the German sentence "ich essen leckerige Pizze" to "ich esse leckere Pizzen", with removed words struck through, added words highlighted, and a tooltip giving the reason for one change](voran_screenshot.jpg)

## Requirements

- Chrome 148 or newer (or another Chromium browser based on version 148 or newer), or desktop Firefox 140 or newer
- An API key from Anthropic or OpenAI
- Only to build it yourself: Node.js 26 or newer

## Install

Download Voran from the [latest release](https://github.com/idosius/voran/releases/latest). No build needed.

**Firefox**

Click `voran-firefox-<version>.xpi` on the release page and confirm when Firefox asks to add Voran. The add-on is signed by Mozilla, stays installed after a restart, and updates itself when a new release comes out.

**Chrome and other Chromium browsers**

1. Download `voran-chrome-<version>.zip` and unzip it into a folder you'll keep (Chrome loads Voran from there, so don't delete it).
2. Open the extensions page (`chrome://extensions` in Chrome, `edge://extensions` in Edge, `brave://extensions` in Brave) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder.

Chrome doesn't update an unpacked extension. To update, unzip the new release over the same folder and click the reload icon on Voran's card.

Voran is tested in Chrome. Edge, Brave, Opera and Vivaldi use the same extension system, so the Chrome build should work there too.

**Build from source**

```sh
npm ci
npm run build
```

This creates one folder per browser: `dist/chrome/` and `dist/firefox/`. Load `dist/chrome/` with **Load unpacked** as above. For Firefox, run `npm run start:firefox` (a fresh Firefox profile with Voran loaded), or open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `dist/firefox/manifest.json`. Firefox removes temporary add-ons when it restarts.

## Setup

Voran opens its options page right after you install it. There you:

1. **Pick the AI service** under **Use AI from**. Anthropic is the default; OpenAI is the alternative.
2. **Paste your API key** for that service. The eye button shows the key so you can check it. **Test key** checks that the key works with the chosen service and can use Voran's model. The test is free and uses no tokens, but it can't tell whether your account still has credit.
3. **Allow access** if you see an **Allow access to api.anthropic.com** (or api.openai.com) button. Voran needs it to send your text for correction. If you remove this access later (Chrome: the extension's **Site access** setting; Firefox: `about:addons`), Voran asks for it again. **Test key** asks for access too, if it is missing.
4. **Choose languages.** Set **Language you write in** (required, no default) and **Language for explanations** (default: English). Until the text language is set, Voran shows **No text language set.** with a button to open the options.

Changes save automatically. The page only shows a message when something goes wrong.

## Usage

1. Select some text and right-click it.
2. Pick **Fix text with Voran**. A small "Checking…" label appears over the text while Voran works.
3. If there's something to fix, a dialog shows the changes. Press **Apply correction** (or Enter) to use them. Press **Cancel**, Esc or click outside the dialog to keep your text as it was.

If nothing needs fixing, you see a green checkmark over the text instead and nothing changes.

Where the fix ends up depends on where you selected the text:

| You selected text in…                     | What happens                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<input>`, `<textarea>`, contenteditable  | The text is replaced in place, and Ctrl/Cmd+Z still undoes it. In rich text (e.g. from Gmail or Docs) only the changed words are swapped, so bold, links and lists survive. A fix across a line break becomes plain text. |
| Read-only page text                       | The fixed text is copied to your clipboard.                                                                                                                                                                               |
| Text you edited while the dialog was open | The fixed text is copied to your clipboard, so your edits are not overwritten.                                                                                                                                            |

## How it works

```
right-click -> background (context menu) -> content script (captures selection, shows dialog)
content script -> background (voran:fix) -> api.anthropic.com or api.openai.com -> background -> content script
dialog applied -> content script replaces text
```

- `src/background.ts`: context menu, settings and API key lookup, correction call. The key never reaches page context.
- `src/content.ts`: captures the selection on `contextmenu`, drives the dialog, applies the replacement.
- `src/correction.ts`: provider-neutral prompt, tools, retry, timeout and segment alignment. The model names the mistakes in plain text first (ignored), then calls `submit_correction` (ordered `segments`: unchanged `text` or `original`/`fixed`/`reason`, validated; `fixed` is derived). Segments without a correction mean the text is already correct. No free text is parsed.
- `src/claude.ts`: Anthropic Messages API adapter (model `claude-haiku-5-5`).
- `src/openai.ts`: OpenAI Responses API adapter (model `gpt-6-luna`).
- `src/providers.ts`: provider names, hosts and key links.
- `src/diff.ts`: inline word-level diff via the `diff` package.
- `src/modal.ts`: dialog (a native modal `<dialog>`), pending pill, checkmark and toast (popovers) in a shadow root. All text is inserted with `textContent`; `innerHTML` is banned by lint.
- `src/replace.ts`: selection capture and replacement for fields, contenteditable and read-only text.
- `src/languages.ts`: supported languages (English and native names), settings validation.
- `src/options.ts`, `src/options.html`: provider, API key and language settings (searchable language lists).
- `src/keycheck.ts`: the options page's **Test key** check (a free model lookup at the provider's API).
- `src/permissions.ts`: checks and requests host access to the selected provider's API (revocable in Firefox).

Privacy: your selected text goes only to the provider you chose (OpenAI requests use `store: false`, so OpenAI does not keep them). Each provider has its own stored key, and a key is sent only to its own provider's API. If you paste a key into the wrong provider's field (`sk-ant-…` keys are Anthropic's, other `sk-…` keys OpenAI's), Voran refuses to send it.

## Development

```sh
npm run watch
```

This rebuilds `dist/chrome/` and `dist/firefox/` whenever a source file changes. `manifest.json` and `options.html` are only copied when watch starts, so restart it after editing them.

After each rebuild, reload the extension (Chrome: the reload icon on `chrome://extensions`; Firefox: **Reload** on `about:debugging`, or nothing if you use `npm run start:firefox`), then reload the tab you're testing in.

There is only one `manifest.json`. `build.mjs` derives the Firefox version from it: the background script runs as an event page (`background.scripts`), `minimum_chrome_version` is dropped, `version` comes from `package.json` (in both builds), and `browser_specific_settings.gecko` adds the add-on ID `voran@voran`, the minimum Firefox version and the `update_url` for self-hosted updates (hence `--self-hosted` in `npm run lint:firefox`).

Where to debug:

- **Background script:** Chrome: the **service worker** link on Voran's card on `chrome://extensions`. Firefox: **Inspect** next to Voran on `about:debugging`.
- **Content script and dialog:** the page's own DevTools. The dialog lives under `<voran-root>`.
- **Options page:** DevTools on the options tab.

### Checks

| Command                | What it runs                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| `npm run typecheck`    | `tsc --noEmit` with all strict flags, for `src`/`tests` and configs |
| `npm run lint`         | ESLint with all rules on (exceptions in `eslint.config.js`)         |
| `npm run format:check` | Prettier (`npm run format` to fix)                                  |
| `npm test`             | Vitest with happy-dom and coverage thresholds                       |
| `npm run check`        | All of the above                                                    |
| `npm run lint:firefox` | `web-ext lint --self-hosted` on `dist/firefox/` (build first)       |

ESLint runs with `--max-warnings 0`. `innerHTML`, `outerHTML` and `insertAdjacentHTML` are errors.

The Firefox manifest also has `gecko_android` with a minimum of 142, the first Firefox for Android version that supports `data_collection_permissions`. It's there only so `npm run lint:firefox` passes without warnings. Voran doesn't run on Android (Firefox for Android has no context menus), and desktop Firefox ESR 140 stays the minimum.

### Releasing

To release, run `npm version patch` (or `minor`, `major`) in a pull request. The version lives only in `package.json`: `npm version` updates it and the lockfile, `build.mjs` writes it into the built manifests, and `.npmrc` stops `npm version` from tagging (the workflow makes the tag). AMO signs each version only once, so every release needs a new one. When the PR is merged, `.github/workflows/release.yml` sees that no `v<version>` tag exists yet. It runs `npm run check`, builds with `npm run build:release` (minified, no sourcemaps), signs the Firefox add-on on addons.mozilla.org's unlisted channel (with the source zip for review), then creates the tag and a GitHub release with generated notes and `voran-chrome-<version>.zip`, `voran-firefox-<version>.xpi`, `voran-source-<version>.zip` and `updates.json`. A push that doesn't change the version releases nothing. The Firefox build's `update_url` points at the latest release's `updates.json`, so installed copies update themselves.

The workflow needs the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (an addons.mozilla.org API key).

### Unit tests

`tests/` covers the diff, the Anthropic and OpenAI requests and their errors (with a mocked `fetch`), the cache, the dialog (including that page and model text is never parsed as HTML), selection capture and replacement, permissions, settings and the language picker. `background.ts`, `content.ts` and `options.ts` only wire these together; they're excluded from coverage and tested by hand with the checklist below.

### Manual test checklist

Make an HTML file with a `<textarea>`, an `<input>`, a `<div contenteditable>` and a `<p>`. Open it in both Chrome and Firefox and try text with mistakes, such as:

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
- [ ] Release build (`npm run build:release`): same checks pass; `dist/` has no `.map` files.
- [ ] API access: revoke "Access your data for api.anthropic.com" in `about:addons` > Voran > Permissions (Firefox). Voran shows an error with an **Open options** button; an already-open options page shows **Allow access to api.anthropic.com** without reloading. Dismissing the prompt shows "Permission was not given."; granting hides the button and corrections work again. Cached text and text without letters still give their normal result while access is revoked.

## Project layout

```
manifest.json        extension manifest
build.mjs            esbuild bundling into dist/chrome and dist/firefox
src/                 extension source
tests/               unit tests
eval/                model quality eval (cases, runner, results)
icons/               extension icons
eslint.config.js     lint rules
tsconfig.json        strict config for src and tests
tsconfig.node.json   strict config for build and tool configs
```

## Limitations

- Your API key is stored unencrypted in `chrome.storage.local`.
- Firefox removes a temporary add-on when it restarts. Firefox for Android has no context menus, so Voran doesn't work there.
- You can check up to 8000 characters at a time.
- Voran corrects text only in the language you set. Text that is clearly in another language comes back unchanged, and text that mixes languages is not supported. Change the setting to correct another language.
- Only languages written in the Latin alphabet are supported; 29 are listed in `src/languages.ts`.
- Text inside a page's own shadow DOM can't be replaced in place; the fixed text is copied instead.
- Read-only and disabled fields are never changed; the fixed text is copied instead.
- A correction gives up after 60 seconds. That includes one automatic retry if the model answers without using its tools.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md). Contributing requires agreeing to the contributor license grant described there.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE.md). Voran is free for personal, research, hobby and other noncommercial use, and for noncommercial organizations. For commercial use, contact the author about a separate license.
