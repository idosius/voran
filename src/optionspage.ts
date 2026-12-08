import { attachCombobox } from './combobox';
import {
  STORAGE_KEYS_API_KEY,
  STORAGE_KEY_LANGUAGE,
  STORAGE_KEY_PROVIDER,
  STORAGE_KEY_REASON_LANGUAGE,
} from './constants';
import {
  DEFAULT_SETTINGS,
  LANGUAGES,
  SAME_LABEL,
  SAME_LANGUAGE,
  languageFromLabel,
  languageLabel,
  normalizeSettings,
} from './languages';
import { type KeyCheck, checkApiKey } from './keycheck';
import { type PermissionsApi, hasApiAccess, requestApiAccess } from './permissions';
import {
  DEFAULT_PROVIDER,
  PROVIDERS,
  PROVIDER_INFO,
  type ProviderId,
  apiKeySchema,
  providerIdSchema,
} from './providers';
import * as z from './zod';

/**
The subset of `chrome.storage.StorageArea` the options page needs.
*/
export interface OptionsStorage {
  get: (keys: string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
}

interface PermissionEvent {
  addListener: (callback: () => void) => void;
}

/**
The subset of `chrome.permissions` the options page needs: checks, requests and change events.
*/
export interface OptionsPermissions extends PermissionsApi {
  onAdded: PermissionEvent;
  onRemoved: PermissionEvent;
}

export interface OptionsDeps {
  readonly storage: OptionsStorage;
  readonly permissions: OptionsPermissions;
  // Tests a key against its provider; `checkApiKey` unless a test passes a fake.
  readonly checkKey?: (provider: ProviderId, apiKey: string) => Promise<KeyCheck>;
}

function requireElement<T extends HTMLElement>(doc: Document, id: string, type: new () => T): T {
  const element = doc.querySelector(`#${id}`);
  if (!(element instanceof type)) {
    throw new TypeError(`Missing #${id}`);
  }
  return element;
}

const MISSING_LANGUAGE = 'Choose the language you write in.';
const NO_PERMISSION = 'Permission was not given.';
const UNKNOWN_LANGUAGE = 'Pick a language from the list.';

/**
Lists `note` first in the description of `field` while `shown`, else leaves it out, keeping the
field's other descriptions (its hint). An empty note is left out rather than referenced, as a
reference to it would still add whitespace to the description.
*/
function describeWith(field: HTMLElement, note: HTMLElement, shown: boolean): void {
  const others = (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((id) => id !== '' && id !== note.id);
  field.setAttribute('aria-describedby', (shown ? [note.id, ...others] : others).join(' '));
}

/**
Shows `message` under a field whose text was not saved and marks the field invalid (outlined in red,
announced as part of its description), or clears both when `message` is undefined.
*/
function showFieldError(
  field: HTMLInputElement,
  error: HTMLElement,
  message: string | undefined,
): void {
  field.setAttribute('aria-invalid', String(message !== undefined));
  error.textContent = message ?? '';
  error.hidden = message === undefined;
  describeWith(field, error, message !== undefined);
}

/**
Resolves the typed explanation language to a stored value: `SAME_LANGUAGE` for its label or an empty input, else a language id. Undefined when the text names no known language.
*/
function resolveReasonLanguage(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === '' || trimmed.toLowerCase() === SAME_LABEL.toLowerCase()
    ? SAME_LANGUAGE
    : languageFromLabel(trimmed)?.id;
}

/**
Wires the options page in `doc` (the markup of `options.html`) to storage and permissions. Resolves
once the stored settings are shown, or failed to load.
*/
export async function attachOptions(doc: Document, deps: OptionsDeps): Promise<void> {
  const { storage, permissions, checkKey = checkApiKey } = deps;

  const form = requireElement(doc, 'form', HTMLFormElement);
  const input = requireElement(doc, 'apiKey', HTMLInputElement);
  const languageInput = requireElement(doc, 'language', HTMLInputElement);
  const reasonLanguageInput = requireElement(doc, 'reasonLanguage', HTMLInputElement);
  const languageError = requireElement(doc, 'languageError', HTMLParagraphElement);
  const reasonLanguageError = requireElement(doc, 'reasonLanguageError', HTMLParagraphElement);
  const status = requireElement(doc, 'status', HTMLParagraphElement);
  const providerSelect = requireElement(doc, 'provider', HTMLSelectElement);
  const providerHint = requireElement(doc, 'providerHint', HTMLParagraphElement);
  const keyLabel = requireElement(doc, 'apiKeyLabel', HTMLSpanElement);
  const keyError = requireElement(doc, 'keyError', HTMLParagraphElement);
  const keyHint = requireElement(doc, 'keyHint', HTMLSpanElement);
  const keyLink = requireElement(doc, 'keyLink', HTMLAnchorElement);
  const toggleKey = requireElement(doc, 'toggleKey', HTMLButtonElement);
  const testKey = requireElement(doc, 'testKey', HTMLButtonElement);
  const keyCheck = requireElement(doc, 'keyCheck', HTMLParagraphElement);
  const fields = [input, languageInput, reasonLanguageInput, providerSelect];
  // Disabled with the fields until the stored settings are loaded, but never saved.
  const controls = [...fields, toggleKey, testKey];
  const access = requireElement(doc, 'access', HTMLElement);
  const accessText = requireElement(doc, 'accessText', HTMLParagraphElement);
  const grantAccess = requireElement(doc, 'grantAccess', HTMLButtonElement);

  for (const provider of PROVIDERS) {
    const option = doc.createElement('option');
    option.value = provider.id;
    option.textContent = provider.company;
    providerSelect.append(option);
  }

  // The key typed for each provider. The key field shows the selected provider's entry and writes
  // back to it on every keystroke, so a save always finds each key under its own provider.
  const keys: Record<ProviderId, string> = { anthropic: '', openai: '', openrouter: '' };
  const shown: { provider: ProviderId } = { provider: DEFAULT_PROVIDER };
  // Fields the user changed, so a required one may now say it is missing.
  const edited = new Set<HTMLElement>();
  // Last known API access per provider; missing until checked.
  const hasAccess: Partial<Record<ProviderId, boolean>> = {};
  // Counts key tests; a test whose number is no longer current was overtaken (new test, key edited
  // or provider switched) and must not show its result or touch the button.
  const keyTest = { current: 0 };

  function selectedProvider(): ProviderId {
    return z.catch(providerIdSchema, DEFAULT_PROVIDER).parse(providerSelect.value);
  }

  function showProvider(id: ProviderId): void {
    const info = PROVIDER_INFO[id];
    shown.provider = id;
    providerSelect.value = id;
    input.value = keys[id];
    providerHint.textContent = `The text you select is sent to ${info.company} to check it.`;
    keyLabel.textContent = `Your ${info.company} API key`;
    // Another provider's key field starts afresh: its key was not edited yet.
    edited.delete(input);
    showFieldError(input, keyError, undefined);
    keyHint.textContent = `Voran needs this to use ${info.company}. It stays in this browser and is sent only to ${info.company}.`;
    keyLink.textContent = `Get an ${info.company} API key`;
    keyLink.href = info.keyUrl;
    accessText.textContent = `To check text, Voran needs permission to connect to ${info.host}.`;
    grantAccess.textContent = `Allow access to ${info.host}`;
    cancelKeyTest();
    void showAccess();
  }

  // The result of the last key test, or nothing. Cleared whenever the key or provider changes, so
  // a result never describes another key.
  function showKeyCheck(result: KeyCheck | undefined): void {
    keyCheck.textContent = result === undefined ? '' : `${result.ok ? '✓ ' : ''}${result.message}`;
    if (result === undefined) {
      delete keyCheck.dataset['result'];
    } else {
      keyCheck.dataset['result'] = result.ok ? 'ok' : 'error';
    }
  }

  function toggleKeyVisibility(): void {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggleKey.setAttribute('aria-pressed', String(show));
  }

  // Must start inside the click: asking for access needs the user gesture, so the last known access
  // decides (an awaited check first would lose the gesture in Firefox). Unknown access counts as
  // missing: asking for access already granted resolves at once, without a prompt.
  async function testCurrentKey(): Promise<void> {
    const { provider } = shown;
    keyTest.current += 1;
    const id = keyTest.current;
    showKeyCheck(undefined);
    testKey.disabled = true;
    testKey.textContent = 'Testing…';
    let result: KeyCheck;
    try {
      result = await runKeyTest(provider);
    } catch {
      result = { ok: false, message: 'The test failed. Try again.' };
    }
    if (id !== keyTest.current) {
      return;
    }
    showKeyCheck(result);
    resetTestButton();
  }

  // Drops a running key test and its result, so the button works again at once for the new key.
  function cancelKeyTest(): void {
    keyTest.current += 1;
    showKeyCheck(undefined);
    resetTestButton();
  }

  function resetTestButton(): void {
    testKey.disabled = false;
    testKey.textContent = 'Test key';
  }

  // The result of testing the key of `provider`.
  async function runKeyTest(provider: ProviderId): Promise<KeyCheck> {
    if (hasAccess[provider] !== true) {
      const granted = await requestApiAccess(permissions, provider);
      void showAccess();
      if (!granted) {
        return { ok: false, message: NO_PERMISSION };
      }
    }
    return checkKey(provider, keys[provider]);
  }

  // The user can withhold API access (Chrome site access setting, Firefox about:addons), also while
  // this page is open. Only the selected provider's API matters.
  async function showAccess(): Promise<void> {
    const { provider } = shown;
    const granted = await hasApiAccess(permissions, provider);
    hasAccess[provider] = granted;
    // A check for a provider switched away from meanwhile must not hide the current one's box.
    if (shown.provider === provider) {
      access.hidden = granted;
    }
  }

  async function grant(): Promise<void> {
    status.textContent = '';
    if (!(await requestApiAccess(permissions, shown.provider))) {
      status.textContent = NO_PERMISSION;
    }
    await showAccess();
  }

  const labels = LANGUAGES.map((language) => languageLabel(language));
  attachCombobox(languageInput, labels);
  attachCombobox(reasonLanguageInput, [SAME_LABEL, ...labels]);

  // The label of a known language id, else `fallback`.
  function labelFor(id: string | undefined, fallback: string): string {
    const language = LANGUAGES.find((candidate) => candidate.id === id);
    return language === undefined ? fallback : languageLabel(language);
  }

  // The text language has no default: the field stays empty until the user picks one.
  function showSettings(language: string | undefined, reasonLanguage: string): void {
    languageInput.value = labelFor(language, '');
    reasonLanguageInput.value = labelFor(reasonLanguage, SAME_LABEL);
  }

  showSettings(undefined, DEFAULT_SETTINGS.reasonLanguage);
  showProvider(DEFAULT_SETTINGS.provider);

  async function load(): Promise<void> {
    try {
      await showStored();
    } catch {
      status.textContent = 'Could not load your saved settings. Reload this page.';
    }
  }

  async function showStored(): Promise<void> {
    const stored = await storage.get([
      ...Object.values(STORAGE_KEYS_API_KEY),
      STORAGE_KEY_LANGUAGE,
      STORAGE_KEY_REASON_LANGUAGE,
      STORAGE_KEY_PROVIDER,
    ]);
    for (const { id } of PROVIDERS) {
      keys[id] = z.catch(apiKeySchema, '').parse(stored[STORAGE_KEYS_API_KEY[id]]);
    }
    const settings = normalizeSettings(stored);
    showSettings(settings.language, settings.reasonLanguage);
    showProvider(settings.provider);
    for (const control of controls) {
      control.disabled = false;
    }
  }

  // Saving before the stored values are loaded would overwrite them with the defaults.
  for (const control of controls) {
    control.disabled = true;
  }
  const loaded = load();

  /**
  Writes the whole page state: provider and every provider's key always, each language only when it names a known language. An empty text language is invalid, never saved: the stored one stays. Each save reads the current state, so the order of queued saves does not matter.
  */
  async function save(): Promise<void> {
    status.textContent = '';
    const languageText = languageInput.value.trim();
    const language = languageFromLabel(languageText)?.id;
    const reasonLanguage = resolveReasonLanguage(reasonLanguageInput.value);
    const provider = selectedProvider();
    showFieldError(
      languageInput,
      languageError,
      languageText === ''
        ? edited.has(languageInput)
          ? MISSING_LANGUAGE
          : undefined
        : language === undefined
          ? UNKNOWN_LANGUAGE
          : undefined,
    );
    showFieldError(
      input,
      keyError,
      edited.has(input) && keys[provider].trim() === ''
        ? `Paste your ${PROVIDER_INFO[provider].company} API key.`
        : undefined,
    );
    showFieldError(
      reasonLanguageInput,
      reasonLanguageError,
      reasonLanguage === undefined ? UNKNOWN_LANGUAGE : undefined,
    );
    try {
      await write(provider, language, reasonLanguage);
    } catch {
      status.textContent = 'Could not save your settings. Try again.';
      return;
    }
    // Saving succeeds silently. Invalid text stays in its field to be fixed; the error under the
    // field says why.
    if (language !== undefined && reasonLanguage !== undefined) {
      showSettings(language, reasonLanguage);
    }
  }

  async function write(
    provider: ProviderId,
    language: string | undefined,
    reasonLanguage: string | undefined,
  ): Promise<void> {
    const trimmed = PROVIDERS.map(({ id }) => [STORAGE_KEYS_API_KEY[id], keys[id].trim()] as const);
    await storage.set({
      [STORAGE_KEY_PROVIDER]: provider,
      ...Object.fromEntries(trimmed.filter(([, key]) => key !== '')),
      ...(language !== undefined && { [STORAGE_KEY_LANGUAGE]: language }),
      ...(reasonLanguage !== undefined && { [STORAGE_KEY_REASON_LANGUAGE]: reasonLanguage }),
    });
    const cleared = trimmed.filter(([, key]) => key === '').map(([name]) => name);
    if (cleared.length > 0) {
      await storage.remove(cleared);
    }
  }

  // Saves run one after another so quick consecutive changes cannot interleave their writes.
  const queue = { tail: Promise.resolve() };

  async function saveAfter(previous: Promise<void>): Promise<void> {
    await previous;
    await save();
  }

  function queueSave(): void {
    queue.tail = saveAfter(queue.tail);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
  });
  input.addEventListener('input', () => {
    keys[shown.provider] = input.value;
    cancelKeyTest();
    // The missing-key error goes as soon as there is a key; a new one waits for the next save.
    if (input.value.trim() !== '') {
      showFieldError(input, keyError, undefined);
    }
  });
  toggleKey.addEventListener('click', toggleKeyVisibility);
  testKey.addEventListener('click', () => {
    void testCurrentKey();
  });
  // Show the newly selected provider's own key; the previous one stays stored under its provider.
  providerSelect.addEventListener('change', () => {
    showProvider(selectedProvider());
  });
  for (const field of fields) {
    field.addEventListener('change', () => {
      edited.add(field);
      queueSave();
    });
  }
  // Typed into and emptied again fires no change event, yet the user did leave it empty.
  for (const [field, error, message] of [
    [languageInput, languageError, (): string => MISSING_LANGUAGE],
    [input, keyError, (): string => `Paste your ${PROVIDER_INFO[shown.provider].company} API key.`],
  ] as const) {
    field.addEventListener('input', () => {
      edited.add(field);
    });
    field.addEventListener('blur', () => {
      if (edited.has(field) && field.value.trim() === '') {
        showFieldError(field, error, message());
      }
    });
  }

  grantAccess.addEventListener('click', () => {
    void grant();
  });
  permissions.onAdded.addListener(() => {
    void showAccess();
  });
  permissions.onRemoved.addListener(() => {
    void showAccess();
  });

  await loaded;
}
