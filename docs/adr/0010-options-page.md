# 10. Options page

Date: 2026-12-08. Status: accepted. Files: `src/optionspage.ts`, `src/languages.ts`, `src/combobox.ts`, `src/options.html`.

## Saving

- Autosave, silent on success. Invalid text stays in its field to be fixed and the error under the field says why; the field is marked invalid (outlined, announced as part of its description). A required field shows "missing" only after the user changed it; typing into a field and emptying it again fires no change event, so that case is handled separately. The missing-key error goes as soon as there is a key; a new error waits for the next save.
- Each save writes the whole page state (provider and every provider's key always, each language only when it names a known language) and reads the current state, so the order of queued saves does not matter. Saves still run one after another, so quick consecutive changes cannot interleave their writes. Nothing is saved before the stored values are loaded, which would overwrite them with the defaults; fields stay disabled until then.
- Stored values are validated on read, so arbitrary stored text never reaches the prompt. The text language has no default and no auto-detect: undefined until the user picks one; "same" is valid only for the reason language. Other settings fall back to their defaults. Language names are the English name, used verbatim in the prompt and as the stored value. Typed text matches the full label, English or native name, ignoring case and surrounding whitespace.

## Keys and access

- The page keeps the key typed for each provider. The key field shows the selected provider's entry and writes back to it on every keystroke, so a save always finds each key under its own provider; switching provider shows that provider's key, the previous one stays stored.
- **Test key** must start inside the click: asking for access needs the user gesture, so the last known access decides (an awaited check first would lose the gesture in Firefox). Unknown access counts as missing: asking for access already granted resolves at once. Each test is numbered; one that was overtaken (new test, key edited, provider switched) shows no result and leaves the button alone, and editing the key drops a running test so the button works again at once. A result is cleared whenever key or provider changes, so it never describes another key.
- Access can be withdrawn while the page is open; only the selected provider's API matters, and a late check for a provider switched away from must not hide the current one's notice.
- The key field uses an `autocomplete` value other than `off`, which browsers ignore on password fields and then offer to save the key.

## Combobox

The language inputs are always-visible dropdowns with autocomplete, created around an input in a `.combo` wrapper; text is set with `textContent`. Opening starts on the current value; while filtering, the first match is ready for Enter. Focus moves on mousedown, so the button and options prevent mousedown (preventing only pointerdown keeps focus in Chrome but not Firefox, where the input would blur and close the list before the click lands).
