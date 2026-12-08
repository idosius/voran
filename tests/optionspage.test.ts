import { screen, waitFor, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyCheck } from '../src/keycheck';
import {
  type OptionsDeps,
  type OptionsPermissions,
  type OptionsStorage,
  attachOptions,
} from '../src/optionspage';
import { type MemoryStorage, memoryStorage, mountOptionsPage } from './helpers';

interface FakePermissions extends OptionsPermissions {
  granted: boolean;
  request: ReturnType<typeof vi.fn<OptionsPermissions['request']>>;
  /**
  Simulates the user granting or withdrawing access outside the page.
  */
  change: (granted: boolean) => void;
}

function fakePermissions(granted: boolean): FakePermissions {
  const listeners: (() => void)[] = [];
  const fake: FakePermissions = {
    granted,
    contains: async () => Promise.resolve(fake.granted),
    request: vi.fn<OptionsPermissions['request']>(async () => Promise.resolve(fake.granted)),
    onAdded: {
      addListener: (callback): void => {
        listeners.push(callback);
      },
    },
    onRemoved: {
      addListener: (callback): void => {
        listeners.push(callback);
      },
    },
    change: (now) => {
      fake.granted = now;
      for (const listener of listeners) {
        listener();
      }
    },
  };
  return fake;
}

async function open({
  stored = {},
  permissions = fakePermissions(true),
  checkKey,
}: {
  stored?: Record<string, unknown>;
  permissions?: OptionsPermissions;
  checkKey?: OptionsDeps['checkKey'];
} = {}): Promise<MemoryStorage> {
  const storage = memoryStorage(stored);
  await attachOptions(document, {
    storage,
    permissions,
    ...(checkKey !== undefined && { checkKey }),
  });
  return storage;
}

const MISSING = 'Choose the language you write in.';
const UNKNOWN = 'Pick a language from the list.';
const LANGUAGE_HINT = 'Voran corrects text in this language.';
const REASON_HINT = 'Voran explains each change in this language.';

function providerSelect(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Use AI from' });
}

function settingsForm(): HTMLFormElement {
  const form = screen.getByRole('form', { name: 'Settings' });
  if (!(form instanceof HTMLFormElement)) {
    throw new TypeError('not a form');
  }
  return form;
}

function languageInput(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Language you write in' });
}

function reasonInput(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Language for explanations' });
}

async function alertSays(text: string): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole('alert')).toHaveTextContent(text);
  });
}

function expectNoAlert(): void {
  expect(screen.getByRole('alert')).toBeEmptyDOMElement();
}

function toggle(): HTMLElement {
  return screen.getByRole('button', { name: 'Show API key' });
}

function testButton(): HTMLElement {
  return screen.getByRole('button', { name: /^Test(?:ing)?/u });
}

describe('options page', () => {
  beforeEach(() => {
    mountOptionsPage();
  });

  describe(attachOptions, () => {
    it('shows the stored settings and key', async () => {
      await open({ stored: { apiKey: 'sk-ant-1', language: 'German', reasonLanguage: 'English' } });

      expect(providerSelect()).toHaveValue('anthropic');
      expect(screen.getByLabelText('Your Anthropic API key (required)')).toHaveValue('sk-ant-1');
      // Not "off", which browsers ignore on password fields and then offer to save the key.
      expect(screen.getByLabelText('Your Anthropic API key (required)')).toHaveAttribute(
        'autocomplete',
        'new-password',
      );
      expect(languageInput()).toHaveValue('German — Deutsch');
      expect(reasonInput()).toHaveValue('English');
    });

    it('shows the defaults when nothing is stored: key and text language empty, required, no errors yet', async () => {
      await open();

      expect(languageInput()).toHaveValue('');
      expect(languageInput()).toBeRequired();
      expect(languageInput()).not.toHaveAttribute('aria-invalid', 'true');
      expect(languageInput()).toHaveAccessibleDescription(LANGUAGE_HINT);
      expect(reasonInput()).toHaveValue('English');
      expect(reasonInput()).toBeValid();
      expect(reasonInput()).not.toBeRequired();

      const key = screen.getByLabelText('Your Anthropic API key (required)');

      expect(key).toHaveValue('');
      expect(key).toBeRequired();
      expect(key).not.toHaveAttribute('aria-invalid', 'true');
      expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
      expect(screen.queryByText(/^Paste your/u)).not.toBeInTheDocument();
    });

    it('flags an empty key only after the user changed it, until a key is typed', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });
      const key = screen.getByLabelText('Your Anthropic API key (required)');

      await user.clear(key);
      await user.tab();
      await waitFor(() => {
        expect(key).toHaveAccessibleDescription(
          /^Paste your Anthropic API key\. Voran needs this/u,
        );
      });

      expect(key).toBeInvalid();
      expect(storage.data).not.toHaveProperty('apiKey');

      await user.type(key, 's');

      expect(key).toHaveAttribute('aria-invalid', 'false');
      expect(screen.queryByText('Paste your Anthropic API key.')).not.toBeInTheDocument();
    });

    it('flags a required field typed into and emptied again on leaving it', async () => {
      const user = userEvent.setup();
      await open();

      await user.type(languageInput(), 'Ger');
      await user.clear(languageInput());
      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), 's');

      expect(screen.getByText(MISSING)).toBeVisible();
      expect(languageInput()).toHaveAttribute('aria-invalid', 'true');

      await user.clear(screen.getByLabelText('Your Anthropic API key (required)'));
      await user.tab();

      expect(screen.getByText('Paste your Anthropic API key.')).toBeVisible();
    });

    it("does not flag the other provider's empty key after switching", async () => {
      const user = userEvent.setup();
      await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

      await user.clear(screen.getByLabelText('Your Anthropic API key (required)'));
      await user.tab();

      await expect(screen.findByText('Paste your Anthropic API key.')).resolves.toBeVisible();

      await user.selectOptions(providerSelect(), 'OpenAI');
      await waitFor(() => {
        expect(screen.queryByText(/^Paste your/u)).not.toBeInTheDocument();
      });

      expect(screen.getByLabelText('Your OpenAI API key (required)')).not.toHaveAttribute(
        'aria-invalid',
        'true',
      );
    });

    it('does not offer auto-detect', async () => {
      const user = userEvent.setup();
      await open();

      await user.type(languageInput(), 'a');

      expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
      expect(screen.queryByRole('option', { name: /auto/iu })).not.toBeInTheDocument();
    });

    it('refuses markup that lacks a field', async () => {
      document.body.replaceChildren();

      await expect(
        attachOptions(document, { storage: memoryStorage(), permissions: fakePermissions(true) }),
      ).rejects.toThrow('Missing #form');
    });

    it('keeps the fields disabled until the stored settings are loaded', async () => {
      const { promise, resolve } = Promise.withResolvers<Record<string, unknown>>();
      const storage: OptionsStorage = {
        get: async () => promise,
        set: async () => Promise.resolve(),
        remove: async () => Promise.resolve(),
      };
      const attached = attachOptions(document, { storage, permissions: fakePermissions(true) });

      expect(providerSelect()).toBeDisabled();
      expect(languageInput()).toBeDisabled();
      expect(screen.getByLabelText('Your Anthropic API key (required)')).toBeDisabled();

      resolve({ provider: 'openai', apiKeyOpenai: 'sk-proj-2' });
      await attached;

      expect(providerSelect()).toBeEnabled();
      expect(screen.getByLabelText('Your OpenAI API key (required)')).toHaveValue('sk-proj-2');
    });

    it('says so when the stored settings cannot be loaded', async () => {
      const storage: OptionsStorage = {
        get: async () => Promise.reject(new Error('storage gone')),
        set: async () => Promise.resolve(),
        remove: async () => Promise.resolve(),
      };
      await attachOptions(document, { storage, permissions: fakePermissions(true) });

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not load your saved settings. Reload this page.',
      );
      expect(providerSelect()).toBeDisabled();
    });

    it('shows the selected provider and its own key', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

      await user.selectOptions(providerSelect(), 'OpenAI');

      expect(screen.getByLabelText('Your OpenAI API key (required)')).toHaveValue('');
      expect(providerSelect()).toHaveAccessibleDescription(
        'The text you select is sent to OpenAI to check it.',
      );
      expect(screen.getByLabelText('Your OpenAI API key (required)')).toHaveAccessibleDescription(
        'Voran needs this to use OpenAI. It stays in this browser and is sent only to OpenAI.',
      );
      expect(screen.getByRole('link', { name: 'Get an OpenAI API key' })).toHaveAttribute(
        'href',
        'https://platform.openai.com/api-keys',
      );

      await waitFor(() => {
        expect(storage.data).toMatchObject({ provider: 'openai', apiKey: 'sk-ant-1' });
      });
      expectNoAlert();

      await user.type(screen.getByLabelText('Your OpenAI API key (required)'), 'sk-proj-2');
      await user.selectOptions(providerSelect(), 'Anthropic');

      expect(screen.getByLabelText('Your Anthropic API key (required)')).toHaveValue('sk-ant-1');

      await user.selectOptions(providerSelect(), 'OpenAI');

      expect(screen.getByLabelText('Your OpenAI API key (required)')).toHaveValue('sk-proj-2');

      await user.selectOptions(providerSelect(), 'OpenRouter');

      expect(screen.getByLabelText('Your OpenRouter API key (required)')).toHaveValue('');
      expect(screen.getByRole('link', { name: 'Get an OpenRouter API key' })).toHaveAttribute(
        'href',
        'https://openrouter.ai/settings/keys',
      );

      await user.type(screen.getByLabelText('Your OpenRouter API key (required)'), 'sk-or-v1-3');
      await user.tab();
      await waitFor(() => {
        expect(storage.data).toMatchObject({
          provider: 'openrouter',
          apiKeyOpenai: 'sk-proj-2',
          apiKeyOpenrouter: 'sk-or-v1-3',
        });
      });

      await waitFor(() => {
        expect(storage.data).toMatchObject({ apiKey: 'sk-ant-1', apiKeyOpenai: 'sk-proj-2' });
      });
      expectNoAlert();
    });

    it('saves a typed key, trimmed, together with the languages', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { language: 'German' } });

      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), '  sk-ant-1 ');
      await user.tab();
      await waitFor(() => {
        expect(storage.data).toStrictEqual({
          provider: 'anthropic',
          apiKey: 'sk-ant-1',
          language: 'German',
          reasonLanguage: 'English',
        });
      });
      expectNoAlert();
    });

    it('saves a key without flagging the untouched text language', async () => {
      const user = userEvent.setup();
      const storage = await open();

      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), 'sk-ant-1');
      await user.tab();
      await waitFor(() => {
        expect(storage.data).toStrictEqual({
          provider: 'anthropic',
          apiKey: 'sk-ant-1',
          reasonLanguage: 'English',
        });
      });

      expect(languageInput()).not.toHaveAttribute('aria-invalid', 'true');
      expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
    });

    it('saves the explanation language while the text language is not chosen', async () => {
      const user = userEvent.setup();
      const storage = await open();

      await user.clear(reasonInput());
      await user.type(reasonInput(), 'German');
      await user.tab();
      await waitFor(() => {
        expect(storage.data).toMatchObject({ reasonLanguage: 'German' });
      });

      expect(storage.data).not.toHaveProperty('language');
      expect(reasonInput()).toBeValid();
      expect(languageInput()).toHaveAccessibleDescription(LANGUAGE_HINT);
    });

    it('refuses an emptied text language and keeps the stored one', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

      expect(languageInput()).toBeValid();
      expect(languageInput()).toHaveAccessibleDescription(LANGUAGE_HINT);

      await user.clear(languageInput());
      await user.tab();
      await waitFor(() => {
        expect(languageInput()).toHaveAccessibleDescription(`${MISSING} ${LANGUAGE_HINT}`);
      });

      expect(languageInput()).toBeInvalid();
      expect(storage.data).toMatchObject({ language: 'German', apiKey: 'sk-ant-1' });
    });

    it('clears the error once a language is picked', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { apiKey: 'sk-ant-1' } });

      expect(languageInput()).toBeInvalid();

      await user.type(languageInput(), 'German');
      await user.tab();
      await waitFor(() => {
        expect(storage.data).toMatchObject({ language: 'German' });
      });

      expect(languageInput()).toBeValid();
      expect(languageInput()).toHaveAccessibleDescription(LANGUAGE_HINT);
      expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
    });

    it('removes a cleared key', async () => {
      const user = userEvent.setup();
      const storage = await open({
        stored: { apiKey: 'sk-ant-1', apiKeyOpenai: 'sk-proj-2', language: 'German' },
      });

      await user.clear(screen.getByLabelText('Your Anthropic API key (required)'));
      await user.tab();
      await waitFor(() => {
        expect(storage.data).not.toHaveProperty('apiKey');
      });
      expectNoAlert();

      expect(storage.data).toHaveProperty('apiKeyOpenai', 'sk-proj-2');
    });

    it('saves a language picked from the list and shows its label', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { apiKey: 'sk-ant-1' } });

      await user.clear(languageInput());
      await user.type(languageInput(), 'deutsch');
      await user.click(screen.getByRole('option', { name: 'German — Deutsch' }));
      await waitFor(() => {
        expect(storage.data).toMatchObject({ language: 'German', reasonLanguage: 'English' });
      });

      expect(languageInput()).toHaveValue('German — Deutsch');
    });

    it('treats an empty language field as the special value', async () => {
      const user = userEvent.setup();
      const storage = await open({
        stored: {
          apiKey: 'sk-ant-1',
          language: 'German',
          reasonLanguage: 'English',
        },
      });

      await user.clear(reasonInput());
      await user.tab();
      await waitFor(() => {
        expect(storage.data).toMatchObject({ language: 'German', reasonLanguage: 'same' });
      });

      expect(reasonInput()).toHaveValue('Same as text');
    });

    it('keeps the stored languages when one names no known language', async () => {
      const user = userEvent.setup();
      const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

      await user.clear(languageInput());
      await user.type(languageInput(), 'Klingon');
      await user.tab();
      await waitFor(() => {
        expect(languageInput()).toHaveAccessibleDescription(`${UNKNOWN} ${LANGUAGE_HINT}`);
      });

      expect(languageInput()).toBeInvalid();
      expect(languageInput()).toHaveValue('Klingon');
      expect(storage.data).toMatchObject({ language: 'German', provider: 'anthropic' });

      await user.clear(reasonInput());
      await user.type(reasonInput(), 'Elvish');
      await user.tab();
      await waitFor(() => {
        expect(reasonInput()).toHaveAccessibleDescription(`${UNKNOWN} ${REASON_HINT}`);
      });

      expect(reasonInput()).toBeInvalid();
    });

    it('says so when saving fails', async () => {
      const user = userEvent.setup();
      const storage = memoryStorage();
      vi.spyOn(storage, 'set').mockRejectedValue(new Error('quota'));
      await attachOptions(document, { storage, permissions: fakePermissions(true) });

      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), 'sk-ant-1');
      await user.tab();
      await alertSays('Could not save your settings. Try again.');
    });

    it('runs quick consecutive saves one after another', async () => {
      const user = userEvent.setup();
      const storage = memoryStorage();
      const first = Promise.withResolvers<undefined>();
      const set = vi
        .spyOn(storage, 'set')
        .mockImplementationOnce(async () => first.promise)
        .mockResolvedValue(undefined);
      await attachOptions(document, { storage, permissions: fakePermissions(true) });

      await user.selectOptions(providerSelect(), 'OpenAI');
      await user.selectOptions(providerSelect(), 'Anthropic');

      expect(set).toHaveBeenCalledExactlyOnceWith({
        provider: 'openai',
        reasonLanguage: 'English',
      });

      first.resolve(undefined);
      await waitFor(() => {
        expect(set).toHaveBeenCalledTimes(2);
      });

      expect(set).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'anthropic' }));
    });

    it('keeps the page when the form is submitted', async () => {
      const submit = vi.fn<(event: Event) => void>();
      document.addEventListener('submit', submit);
      // A valid form: the required key and text language are set.
      await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

      settingsForm().requestSubmit();
      document.removeEventListener('submit', submit);

      expect(submit).toHaveBeenCalledExactlyOnceWith(expect.any(SubmitEvent));
      expect(submit.mock.calls[0]?.[0].defaultPrevented).toBe(true);
    });
  });

  describe('access to the API', () => {
    it('hides the grant button while access is granted', async () => {
      await open({ permissions: fakePermissions(true) });
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /Allow access/u })).not.toBeInTheDocument();
      });
    });

    it('asks for access to the selected provider and reports a refusal', async () => {
      const user = userEvent.setup();
      const permissions = fakePermissions(false);
      await open({ permissions });

      await user.click(
        await screen.findByRole('button', { name: 'Allow access to api.anthropic.com' }),
      );

      expect(permissions.request).toHaveBeenCalledWith({
        origins: ['https://api.anthropic.com/*'],
      });

      await alertSays('Permission was not given.');

      expect(
        screen.getByRole('region', {
          name: 'To check text, Voran needs permission to connect to api.anthropic.com.',
        }),
      ).toBeVisible();

      await user.selectOptions(providerSelect(), 'OpenAI');

      await expect(
        screen.findByRole('button', { name: 'Allow access to api.openai.com' }),
      ).resolves.toBeVisible();

      await user.selectOptions(providerSelect(), 'OpenRouter');

      await expect(
        screen.findByRole('button', { name: 'Allow access to openrouter.ai' }),
      ).resolves.toBeVisible();
    });

    it('hides the grant button once access is granted', async () => {
      const user = userEvent.setup();
      const permissions = fakePermissions(false);
      permissions.request.mockImplementation(async () => {
        permissions.granted = true;
        return Promise.resolve(true);
      });
      await open({ permissions });

      await user.click(await screen.findByRole('button', { name: /Allow access/u }));
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /Allow access/u })).not.toBeInTheDocument();
      });
      expectNoAlert();
    });

    it('follows access granted or withdrawn outside the page', async () => {
      const permissions = fakePermissions(true);
      await open({ permissions });

      permissions.change(false);

      await expect(screen.findByRole('button', { name: /Allow access/u })).resolves.toBeVisible();

      permissions.change(true);
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /Allow access/u })).not.toBeInTheDocument();
      });
    });
  });

  describe('layout', () => {
    it('groups the AI service with its key, then the languages', async () => {
      await open();

      const service = screen.getByRole('group', { name: 'AI service' });
      const languages = screen.getByRole('group', { name: 'Languages' });

      expect(within(service).getByRole('combobox', { name: 'Use AI from' })).toBeInTheDocument();
      expect(
        within(service).getByLabelText('Your Anthropic API key (required)'),
      ).toBeInTheDocument();
      expect(
        within(languages).getByRole('combobox', { name: 'Language you write in' }),
      ).toBeVisible();
      expect(
        within(languages).getByRole('combobox', { name: 'Language for explanations' }),
      ).toHaveAccessibleDescription(REASON_HINT);

      const groups = screen.getAllByRole('group');

      expect(groups.indexOf(service)).toBeLessThan(groups.indexOf(languages));
    });
  });

  describe('show API key', () => {
    it('shows and hides the typed key', async () => {
      const user = userEvent.setup();
      await open({ stored: { apiKey: 'sk-ant-1' } });
      const key = screen.getByLabelText('Your Anthropic API key (required)');

      expect(key).toHaveAttribute('type', 'password');
      expect(toggle()).toHaveAttribute('aria-pressed', 'false');

      await user.click(toggle());

      expect(key).toHaveAttribute('type', 'text');
      expect(toggle()).toHaveAttribute('aria-pressed', 'true');
      // Still not offered as a password to save.
      expect(key).toHaveAttribute('autocomplete', 'new-password');

      await user.selectOptions(providerSelect(), 'OpenAI');

      expect(screen.getByLabelText('Your OpenAI API key (required)')).toHaveAttribute(
        'type',
        'text',
      );

      await user.click(toggle());

      expect(screen.getByLabelText('Your OpenAI API key (required)')).toHaveAttribute(
        'type',
        'password',
      );
      expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    });

    it('is disabled until the stored settings are loaded', async () => {
      const { promise, resolve } = Promise.withResolvers<Record<string, unknown>>();
      const storage: OptionsStorage = {
        get: async () => promise,
        set: async () => Promise.resolve(),
        remove: async () => Promise.resolve(),
      };
      const attached = attachOptions(document, { storage, permissions: fakePermissions(true) });

      expect(toggle()).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Test key' })).toBeDisabled();

      resolve({});
      await attached;

      expect(toggle()).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Test key' })).toBeEnabled();
    });
  });

  describe('test key', () => {
    type CheckKey = NonNullable<OptionsDeps['checkKey']>;
    const WORKS: KeyCheck = { ok: true, message: 'Your Anthropic key works.' };
    const REJECTED: KeyCheck = { ok: false, message: 'Anthropic did not accept this key.' };

    it('tests the shown key with the selected provider, before it is saved', async () => {
      const user = userEvent.setup();
      const checkKey = vi.fn<CheckKey>(async () => Promise.resolve(WORKS));
      await open({ checkKey });

      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), 'sk-ant-1');
      await user.click(testButton());

      expect(checkKey).toHaveBeenCalledWith('anthropic', 'sk-ant-1');
      await expect(screen.findByRole('status')).resolves.toHaveTextContent(
        '✓ Your Anthropic key works.',
      );
      // Announced by the live region only, not read again as the key field's description.
      expect(
        screen.getByLabelText('Your Anthropic API key (required)'),
      ).toHaveAccessibleDescription(/^Voran needs this/u);

      expectNoAlert();
    });

    it('shows a failed test and clears it when the key changes', async () => {
      const user = userEvent.setup();
      const checkKey = vi.fn<CheckKey>(async () => Promise.resolve(REJECTED));
      await open({ stored: { apiKey: 'sk-ant-bad' }, checkKey });

      await user.click(testButton());

      expect(screen.getByRole('status')).toHaveTextContent('Anthropic did not accept this key.');

      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), 'x');

      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('clears the result when the provider changes', async () => {
      const user = userEvent.setup();
      await open({
        stored: { apiKey: 'sk-ant-1' },
        checkKey: async () => Promise.resolve(WORKS),
      });

      await user.click(testButton());

      expect(screen.getByRole('status')).toHaveTextContent('works');

      await user.selectOptions(providerSelect(), 'OpenAI');

      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('shows Testing… while waiting and drops a test for a key edited meanwhile', async () => {
      const user = userEvent.setup();
      const pending = Promise.withResolvers<KeyCheck>();
      await open({ stored: { apiKey: 'sk-ant-1' }, checkKey: async () => pending.promise });

      await user.click(testButton());

      expect(testButton()).toHaveTextContent('Testing…');
      expect(testButton()).toBeDisabled();

      await user.type(screen.getByLabelText('Your Anthropic API key (required)'), '2');

      // The edited key can be tested at once, without waiting for the old test.
      expect(testButton()).toBeEnabled();
      expect(testButton()).toHaveTextContent('Test key');

      pending.resolve(WORKS);
      await pending.promise;

      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('drops a running test when the provider changes', async () => {
      const user = userEvent.setup();
      const pending = Promise.withResolvers<KeyCheck>();
      await open({
        stored: { apiKey: 'sk-ant-1', apiKeyOpenai: 'sk-proj-2' },
        checkKey: async () => pending.promise,
      });

      await user.click(testButton());

      expect(testButton()).toBeDisabled();

      await user.selectOptions(providerSelect(), 'OpenAI');

      expect(testButton()).toBeEnabled();
      expect(testButton()).toHaveTextContent('Test key');

      pending.resolve(WORKS);
      await pending.promise;

      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('shows only the latest test result when an older test answers last', async () => {
      const user = userEvent.setup();
      const first = Promise.withResolvers<KeyCheck>();
      const second = Promise.withResolvers<KeyCheck>();
      const checkKey = vi
        .fn<CheckKey>()
        .mockImplementationOnce(async () => first.promise)
        .mockImplementationOnce(async () => second.promise);
      await open({ stored: { apiKey: 'sk-ant-1' }, checkKey });
      const keyField = screen.getByLabelText('Your Anthropic API key (required)');

      await user.click(testButton());
      await user.type(keyField, '2');
      await user.click(testButton());
      second.resolve(WORKS);
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('works');
      });
      first.resolve({ ok: false, message: 'Old key rejected.' });
      await first.promise;

      expect(screen.getByRole('status')).toHaveTextContent('works');
      expect(checkKey).toHaveBeenLastCalledWith('anthropic', 'sk-ant-12');
    });

    it('asks for API access first when it is missing', async () => {
      const user = userEvent.setup();
      const permissions = fakePermissions(false);
      permissions.request.mockImplementation(async () => {
        permissions.granted = true;
        return Promise.resolve(true);
      });
      const checkKey = vi.fn<CheckKey>(async () => Promise.resolve(WORKS));
      await open({ stored: { apiKey: 'sk-ant-1' }, permissions, checkKey });

      await expect(screen.findByRole('button', { name: /Allow access/u })).resolves.toBeVisible();

      await user.click(testButton());

      expect(permissions.request).toHaveBeenCalledWith({
        origins: ['https://api.anthropic.com/*'],
      });

      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('works');
      });

      expect(screen.queryByRole('button', { name: /Allow access/u })).not.toBeInTheDocument();
    });

    it('asks for access when it is not known yet for a just selected provider', async () => {
      const user = userEvent.setup();
      const permissions = fakePermissions(true);
      const checkKey = vi.fn<CheckKey>(async () => Promise.resolve(WORKS));
      await open({ stored: { apiKeyOpenai: 'sk-proj-2' }, permissions, checkKey });
      // The access check for OpenAI has not answered when the test starts.
      const never = Promise.withResolvers<boolean>().promise;
      permissions.contains = async (): Promise<boolean> => never;

      await user.selectOptions(providerSelect(), 'OpenAI');
      await user.click(testButton());

      expect(permissions.request).toHaveBeenCalledWith({ origins: ['https://api.openai.com/*'] });

      await waitFor(() => {
        expect(checkKey).toHaveBeenCalledWith('openai', 'sk-proj-2');
      });
    });

    it('runs one test at a time, also while the permission prompt is open', async () => {
      const user = userEvent.setup();
      const permissions = fakePermissions(false);
      const prompt = Promise.withResolvers<boolean>();
      permissions.request.mockImplementation(async () => prompt.promise);
      const checkKey = vi.fn<CheckKey>(async () => Promise.resolve(WORKS));
      await open({ stored: { apiKey: 'sk-ant-1' }, permissions, checkKey });

      await expect(screen.findByRole('button', { name: /Allow access/u })).resolves.toBeVisible();

      await user.dblClick(testButton());

      expect(testButton()).toBeDisabled();
      expect(testButton()).toHaveTextContent('Testing…');
      expect(permissions.request).toHaveBeenCalledExactlyOnceWith({
        origins: ['https://api.anthropic.com/*'],
      });

      permissions.granted = true;
      prompt.resolve(true);
      await waitFor(() => {
        expect(testButton()).toBeEnabled();
      });

      expect(checkKey).toHaveBeenCalledExactlyOnceWith('anthropic', 'sk-ant-1');
    });

    it('recovers when the test itself fails', async () => {
      const user = userEvent.setup();
      await open({
        stored: { apiKey: 'sk-ant-1' },
        checkKey: async () => Promise.reject(new Error('boom')),
      });

      await user.click(testButton());
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('The test failed. Try again.');
      });

      expect(testButton()).toBeEnabled();
      expect(testButton()).toHaveTextContent('Test key');
    });

    it('does not test without API access', async () => {
      const user = userEvent.setup();
      const permissions = fakePermissions(false);
      const checkKey = vi.fn<CheckKey>(async () => Promise.resolve(WORKS));
      await open({ stored: { apiKey: 'sk-ant-1' }, permissions, checkKey });

      await expect(screen.findByRole('button', { name: /Allow access/u })).resolves.toBeVisible();

      await user.click(testButton());
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('Permission was not given.');
      });

      expect(checkKey).not.toHaveBeenCalled();
    });
  });
});
