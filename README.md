# Voran

**Fix your writing and learn while you do it, one right-click away.** ✨

Writing emails, chat messages or forum posts in a language you're still learning? Voran fixes your spelling and grammar and shows you why. You get better at the language just by writing in it, every day, wherever you already write. No flashcards, no separate app.

Works in Chrome, Firefox and other Chromium browsers like Edge, Brave, Opera and Vivaldi, powered by Claude Haiku (or OpenAI's GPT-6 Luna, if that's more your style, or Claude Haiku through OpenRouter).

![Voran dialog correcting the German sentence "ich essen leckerige Pizze" to "ich esse leckere Pizzen", with removed words struck through, added words highlighted, and a tooltip giving the reason for one change](voran_screenshot.jpg)

## Requirements

- Chrome 148 or newer (or another Chromium browser based on version 148 or newer), or desktop Firefox 140 or newer
- An API key from Anthropic, OpenAI or OpenRouter. Your provider bills each check to your account.
- Only to build it yourself: Node.js 26 or newer

## Install

Download Voran from the [latest release](https://github.com/idosius/voran/releases/latest). No build needed.

### Firefox

Click `voran-firefox-<version>.xpi` on the release page and confirm when Firefox asks to add Voran. The add-on is signed by Mozilla, stays installed after a restart, and updates itself when a new release comes out.

### Chrome and other Chromium browsers

1. Download `voran-chrome-<version>.zip` and unzip it into a folder you'll keep (Chrome loads Voran from there, so don't delete it).
2. Open the extensions page (`chrome://extensions` in Chrome, `edge://extensions` in Edge, `brave://extensions` in Brave) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder.

Chrome doesn't update an unpacked extension. To update, unzip the new release over the same folder and click the reload icon on Voran's card.

Voran is tested in Chrome. Other Chromium browsers should work too.

### Build from source

```sh
npm ci
npm run build
```

This creates one folder per browser: `dist/chrome/` and `dist/firefox/`. Load `dist/chrome/` with **Load unpacked** as above. For Firefox, run `npm run start:firefox` (a fresh Firefox profile with Voran loaded), or open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `dist/firefox/manifest.json`. Firefox removes temporary add-ons when it restarts.

## Setup

Voran opens its options page right after you install it. There you:

1. **Pick the AI service** under **Use AI from**. Anthropic is the default; OpenAI and OpenRouter are the alternatives.
2. **Paste your API key** for that service. The eye button shows the key so you can check it. **Test key** checks, for free, that the key works and can use Voran's model. It can't see whether your account still has credit. For OpenRouter it checks only the key: OpenRouter's model list is public.
3. **Allow access** if you see an **Allow access to api.anthropic.com** (or api.openai.com, openrouter.ai) button. Voran needs it to send your text for correction. For OpenRouter you always grant it here. If you remove it later, Voran asks again.
4. **Choose languages.** Set **Language you write in** (required, no default) and **Language for explanations** (default: English). Until the text language is set, Voran shows **No text language set.** with a button to open the options.

Changes save automatically. The page only shows a message when something goes wrong.

## Usage

Set up your key and languages first (see [Setup](#setup)).

1. Select some text and right-click it.
2. Pick **Fix text with Voran**. A small "Checking…" label appears over the text while Voran works.
3. If there's something to fix, a dialog shows the changes. Press **Apply correction** (or Enter) to use them. Press **Cancel**, Esc or click outside the dialog to keep your text as it was.

If nothing needs fixing, you see a green checkmark over the text instead and nothing changes.

### Where the fix ends up

| You selected text in…                     | What happens                                                                                                                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<input>`, `<textarea>`, contenteditable  | The text is replaced in place, and Ctrl/Cmd+Z still undoes it. In rich text (e.g. from Gmail or Docs) only the changed words are swapped, so bold, links and lists survive. If a fix spans a line break, that part loses its formatting. |
| Read-only page text                       | The fixed text is copied to your clipboard.                                                                                                                                                                                              |
| Text you edited while the dialog was open | The fixed text is copied to your clipboard, so your edits are not overwritten.                                                                                                                                                           |

## Privacy

Your selected text goes only to the provider you chose (OpenAI requests use `store: false`, so OpenAI does not keep them; OpenRouter requests use `data_collection: "deny"`, so OpenRouter only routes them to providers that neither store nor train on them). Each provider has its own key, and Voran won't send a key to the wrong provider. Keys are stored unencrypted in `chrome.storage.local`.

## Development

```sh
npm run watch
```

This rebuilds `dist/chrome/` and `dist/firefox/` whenever a source file changes. `manifest.json` and `options.html` are only copied when watch starts, so restart it after editing them.

After each rebuild, reload the extension (Chrome: the reload icon on `chrome://extensions`; Firefox: **Reload** on `about:debugging`, or nothing if you use `npm run start:firefox`), then reload the tab you're testing in.

Where to debug:

- **Background script:** Chrome: the **service worker** link on Voran's card on `chrome://extensions`. Firefox: **Inspect** next to Voran on `about:debugging`.
- **Content script and dialog:** the page's own DevTools. The dialog lives under `<voran-root>`.
- **Options page:** DevTools on the options tab.

### Checks

| Command                 | What it runs                                                        |
| ----------------------- | ------------------------------------------------------------------- |
| `npm run typecheck`     | `tsc --noEmit` with all strict flags, for `src`/`tests` and configs |
| `npm run lint`          | ESLint with all rules on (exceptions in `eslint.config.js`)         |
| `npm run format:check`  | Prettier (`npm run format` to fix)                                  |
| `npm test`              | Vitest with happy-dom                                               |
| `npm run test:coverage` | Same, with coverage thresholds                                      |
| `npm run check`         | All of the above                                                    |
| `npm run lint:firefox`  | `web-ext lint --self-hosted` on `dist/firefox/` (build first)       |

ESLint runs with `--max-warnings 0`. `innerHTML`, `outerHTML` and `insertAdjacentHTML` are errors.

For the browser check and the manual checklist, see [TESTING.md](TESTING.md).

### Releasing

1. On a new branch, run `npm version patch` (or `minor`, `major`). It bumps the version in `package.json` and the lockfile, without a tag.
2. Commit, push and open a pull request.
3. Merge it. `.github/workflows/release.yml` runs the checks, builds, signs the Firefox add-on, then creates the tag `v<version>` and a GitHub release with the Chrome zip, the signed Firefox `.xpi`, the source zip and `updates.json`.

Notes:

- The version lives only in `package.json`. `build.mjs` writes it into both manifests.
- A push to `main` without a new version releases nothing.
- Mozilla accepts each version only once. If a release fails after the upload to Mozilla, for example while waiting for approval, re-run the workflow: it waits for the version Mozilla already has and downloads it instead of uploading it again. Re-run that same run: a new push that keeps the version fails, because Mozilla has a build of older code under that number. A run that fails keeps the Chrome and source zips as a workflow artifact.
- Firefox installs update themselves from the latest release's `updates.json`. Chrome users reinstall by hand.
- The workflow needs the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (an addons.mozilla.org API key).

For how the Firefox manifest is built, see [CONTRIBUTING.md](CONTRIBUTING.md#firefox-manifest).

## Limitations

- Firefox for Android has no context menus, so Voran doesn't work there.
- You can check up to 8000 characters at a time.
- Supports 29 languages that use the Latin alphabet (see `src/languages.ts`).
- Voran checks text in the language you set. To check another language, change the setting. Text that mixes languages isn't supported.
- Text inside a page's own shadow DOM can't be replaced in place; the fixed text is copied instead.
- Read-only and disabled fields are never changed; the fixed text is copied instead.
- A correction gives up after 60 seconds.

## Contributing

Voran isn't accepting contributions at the moment. Bug reports are welcome as issues. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[PolyForm Noncommercial License 1.0.0](LICENSE.md). Voran is free for personal, research, hobby and other noncommercial use, and for noncommercial organizations. For commercial use, contact the author about a separate license.
