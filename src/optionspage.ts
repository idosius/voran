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
import { type PermissionsApi, hasApiAccess, requestApiAccess } from './permissions';
import {
  DEFAULT_PROVIDER,
  PROVIDERS,
  PROVIDER_INFO,
  type ProviderId,
  isProviderId,
} from './providers';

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
}

function requireElement<T extends HTMLElement>(doc: Document, id: string, type: new () => T): T {
  const element = doc.querySelector(`#${id}`);
  if (!(element instanceof type)) {
    throw new TypeError(`Missing #${id}`);
  }
  return element;
}

const MISSING_LANGUAGE = 'Choose the language of the text you correct.';
const UNKNOWN_LANGUAGE = 'Pick a language from the list.';

/**
Shows `message` under a field whose text was not saved and marks the field invalid (outlined in red,
announced through its `aria-describedby`), or clears both when `message` is undefined. The text is
emptied too, since a description reads even hidden referenced text.
*/
function showFieldError(
  field: HTMLInputElement,
  error: HTMLElement,
  message: string | undefined,
): void {
  field.setAttribute('aria-invalid', String(message !== undefined));
  error.textContent = message ?? '';
  error.hidden = message === undefined;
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
  const { storage, permissions } = deps;

  const form = requireElement(doc, 'form', HTMLFormElement);
  const input = requireElement(doc, 'apiKey', HTMLInputElement);
  const languageInput = requireElement(doc, 'language', HTMLInputElement);
  const reasonLanguageInput = requireElement(doc, 'reasonLanguage', HTMLInputElement);
  const languageError = requireElement(doc, 'languageError', HTMLParagraphElement);
  const reasonLanguageError = requireElement(doc, 'reasonLanguageError', HTMLParagraphElement);
  const status = requireElement(doc, 'status', HTMLParagraphElement);
  const providerSelect = requireElement(doc, 'provider', HTMLSelectElement);
  const providerHint = requireElement(doc, 'providerHint', HTMLParagraphElement);
  const keyLabel = requireElement(doc, 'apiKeyLabel', HTMLLabelElement);
  const keyHint = requireElement(doc, 'keyHint', HTMLSpanElement);
  const keyLink = requireElement(doc, 'keyLink', HTMLAnchorElement);
  const fields = [input, languageInput, reasonLanguageInput, providerSelect];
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
  const keys: Record<ProviderId, string> = { anthropic: '', openai: '' };
  const shown: { provider: ProviderId } = { provider: DEFAULT_PROVIDER };

  function selectedProvider(): ProviderId {
    return isProviderId(providerSelect.value) ? providerSelect.value : DEFAULT_PROVIDER;
  }

  function showProvider(id: ProviderId): void {
    const info = PROVIDER_INFO[id];
    shown.provider = id;
    providerSelect.value = id;
    input.value = keys[id];
    providerHint.textContent = `Selected text is sent to ${info.company} for correction.`;
    keyLabel.textContent = `${info.company} API key`;
    keyHint.textContent = `The key is stored locally in this browser profile and sent only to ${info.host}.`;
    keyLink.textContent = `Get an ${info.company} API key`;
    keyLink.href = info.keyUrl;
    accessText.textContent = `Voran needs access to ${info.host} to correct text.`;
    grantAccess.textContent = `Grant access to ${info.host}`;
    void showAccess();
  }

  // The user can withhold API access (Chrome site access setting, Firefox about:addons), also while
  // this page is open. Only the selected provider's API matters.
  async function showAccess(): Promise<void> {
    access.hidden = await hasApiAccess(permissions, shown.provider);
  }

  async function grant(): Promise<void> {
    status.textContent = '';
    if (!(await requestApiAccess(permissions, shown.provider))) {
      status.textContent = 'Access not granted.';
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
      status.textContent = 'Could not load the saved settings. Reload this page.';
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
      const apiKey = stored[STORAGE_KEYS_API_KEY[id]];
      keys[id] = typeof apiKey === 'string' ? apiKey : '';
    }
    const settings = normalizeSettings(stored);
    showSettings(settings.language, settings.reasonLanguage);
    showProvider(settings.provider);
    for (const field of fields) {
      field.disabled = false;
    }
    if (settings.language === undefined) {
      showFieldError(languageInput, languageError, MISSING_LANGUAGE);
    }
  }

  // Saving before the stored values are loaded would overwrite them with the defaults.
  for (const field of fields) {
    field.disabled = true;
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
        ? MISSING_LANGUAGE
        : language === undefined
          ? UNKNOWN_LANGUAGE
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
      status.textContent = 'Could not save the settings.';
      return;
    }
    if (language === undefined || reasonLanguage === undefined) {
      // Invalid text stays in its field to be fixed; the error under the field says why.
      return;
    }
    showSettings(language, reasonLanguage);
    status.textContent =
      keys[provider].trim() === ''
        ? `Saved. No ${PROVIDER_INFO[provider].company} API key set.`
        : 'Saved.';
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
  });
  // Show the newly selected provider's own key; the previous one stays stored under its provider.
  providerSelect.addEventListener('change', () => {
    showProvider(selectedProvider());
  });
  for (const field of fields) {
    field.addEventListener('change', queueSave);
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
