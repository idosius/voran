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

export interface OptionsStorage {
  get: (keys: string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
}

interface PermissionEvent {
  addListener: (callback: () => void) => void;
}

export interface OptionsPermissions extends PermissionsApi {
  onAdded: PermissionEvent;
  onRemoved: PermissionEvent;
}

export interface OptionsDeps {
  readonly storage: OptionsStorage;
  readonly permissions: OptionsPermissions;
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

function describeWith(field: HTMLElement, note: HTMLElement, shown: boolean): void {
  const others = (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((id) => id !== '' && id !== note.id);
  field.setAttribute('aria-describedby', (shown ? [note.id, ...others] : others).join(' '));
}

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

function resolveReasonLanguage(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === '' || trimmed.toLowerCase() === SAME_LABEL.toLowerCase()
    ? SAME_LANGUAGE
    : languageFromLabel(trimmed)?.id;
}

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

  const keys: Record<ProviderId, string> = { anthropic: '', openai: '', openrouter: '' };
  const shown: { provider: ProviderId } = { provider: DEFAULT_PROVIDER };
  const edited = new Set<HTMLElement>();
  const hasAccess: Partial<Record<ProviderId, boolean>> = {};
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

  function cancelKeyTest(): void {
    keyTest.current += 1;
    showKeyCheck(undefined);
    resetTestButton();
  }

  function resetTestButton(): void {
    testKey.disabled = false;
    testKey.textContent = 'Test key';
  }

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

  async function showAccess(): Promise<void> {
    const { provider } = shown;
    const granted = await hasApiAccess(permissions, provider);
    hasAccess[provider] = granted;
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

  function labelFor(id: string | undefined, fallback: string): string {
    const language = LANGUAGES.find((candidate) => candidate.id === id);
    return language === undefined ? fallback : languageLabel(language);
  }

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

  for (const control of controls) {
    control.disabled = true;
  }
  const loaded = load();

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
    if (input.value.trim() !== '') {
      showFieldError(input, keyError, undefined);
    }
  });
  toggleKey.addEventListener('click', toggleKeyVisibility);
  testKey.addEventListener('click', () => {
    void testCurrentKey();
  });
  providerSelect.addEventListener('change', () => {
    showProvider(selectedProvider());
  });
  for (const field of fields) {
    field.addEventListener('change', () => {
      edited.add(field);
      queueSave();
    });
  }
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
