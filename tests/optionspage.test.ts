import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type OptionsPermissions, type OptionsStorage, attachOptions } from '../src/optionspage';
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
}: {
  stored?: Record<string, unknown>;
  permissions?: OptionsPermissions;
} = {}): Promise<MemoryStorage> {
  const storage = memoryStorage(stored);
  await attachOptions(document, { storage, permissions });
  return storage;
}

const MISSING = 'Choose the language of the text you correct.';

function providerSelect(): HTMLElement {
  return screen.getByRole('combobox', { name: 'AI provider' });
}

function languageInput(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Language of the text you correct' });
}

function reasonInput(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Language of the explanation tooltips' });
}

async function statusSays(text: string): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });
}

beforeEach(() => {
  mountOptionsPage();
});

describe('attachOptions', () => {
  it('shows the stored settings and key', async () => {
    await open({ stored: { apiKey: 'sk-ant-1', language: 'German', reasonLanguage: 'English' } });

    expect(providerSelect()).toHaveValue('anthropic');
    expect(screen.getByLabelText('Anthropic API key')).toHaveValue('sk-ant-1');
    // Not "off", which browsers ignore on password fields and then offer to save the key.
    expect(screen.getByLabelText('Anthropic API key')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(languageInput()).toHaveValue('German — Deutsch');
    expect(reasonInput()).toHaveValue('English');
  });

  it('shows the defaults when nothing is stored, with the text language empty and required', async () => {
    await open();

    expect(languageInput()).toHaveValue('');
    expect(languageInput()).toBeRequired();
    expect(languageInput()).toBeInvalid();
    expect(languageInput()).toHaveAccessibleDescription(MISSING);
    expect(reasonInput()).toHaveValue('English');
    expect(reasonInput()).toBeValid();
    expect(reasonInput()).not.toBeRequired();
    expect(screen.getByLabelText('Anthropic API key')).toHaveValue('');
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
    expect(screen.getByLabelText('Anthropic API key')).toBeDisabled();
    resolve({ provider: 'openai', apiKeyOpenai: 'sk-proj-2' });
    await attached;
    expect(providerSelect()).toBeEnabled();
    expect(screen.getByLabelText('OpenAI API key')).toHaveValue('sk-proj-2');
  });

  it('says so when the stored settings cannot be loaded', async () => {
    const storage: OptionsStorage = {
      get: async () => Promise.reject(new Error('storage gone')),
      set: async () => Promise.resolve(),
      remove: async () => Promise.resolve(),
    };
    await attachOptions(document, { storage, permissions: fakePermissions(true) });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Could not load the saved settings. Reload this page.',
    );
    expect(providerSelect()).toBeDisabled();
  });

  it('shows the selected provider and its own key', async () => {
    const user = userEvent.setup();
    const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

    await user.selectOptions(providerSelect(), 'OpenAI');
    expect(screen.getByLabelText('OpenAI API key')).toHaveValue('');
    expect(screen.getByText('Selected text is sent to OpenAI for correction.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The key is stored locally in this browser profile and sent only to api.openai.com.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Get an OpenAI API key' })).toHaveAttribute(
      'href',
      'https://platform.openai.com/api-keys',
    );
    await statusSays('Saved. No OpenAI API key set.');
    expect(storage.data).toMatchObject({ provider: 'openai', apiKey: 'sk-ant-1' });

    await user.type(screen.getByLabelText('OpenAI API key'), 'sk-proj-2');
    await user.selectOptions(providerSelect(), 'Anthropic');
    expect(screen.getByLabelText('Anthropic API key')).toHaveValue('sk-ant-1');
    await user.selectOptions(providerSelect(), 'OpenAI');
    expect(screen.getByLabelText('OpenAI API key')).toHaveValue('sk-proj-2');
    await statusSays('Saved.');
    expect(storage.data).toMatchObject({ apiKey: 'sk-ant-1', apiKeyOpenai: 'sk-proj-2' });
  });

  it('saves a typed key, trimmed, together with the languages', async () => {
    const user = userEvent.setup();
    const storage = await open({ stored: { language: 'German' } });

    await user.type(screen.getByLabelText('Anthropic API key'), '  sk-ant-1 ');
    await user.tab();
    await statusSays('Saved.');
    expect(storage.data).toEqual({
      provider: 'anthropic',
      apiKey: 'sk-ant-1',
      language: 'German',
      reasonLanguage: 'English',
    });
  });

  it('saves a key but flags the missing text language', async () => {
    const user = userEvent.setup();
    const storage = await open();

    await user.type(screen.getByLabelText('Anthropic API key'), 'sk-ant-1');
    await user.tab();
    await waitFor(() => {
      expect(storage.data).toEqual({
        provider: 'anthropic',
        apiKey: 'sk-ant-1',
        reasonLanguage: 'English',
      });
    });
    expect(languageInput()).toBeInvalid();
    expect(languageInput()).toHaveAccessibleDescription(MISSING);
    expect(screen.getByText(MISSING)).toBeVisible();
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
    expect(languageInput()).toHaveAccessibleDescription(MISSING);
  });

  it('refuses an emptied text language and keeps the stored one', async () => {
    const user = userEvent.setup();
    const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });
    expect(languageInput()).toBeValid();
    expect(languageInput()).toHaveAccessibleDescription('');

    await user.clear(languageInput());
    await user.tab();
    await waitFor(() => {
      expect(languageInput()).toHaveAccessibleDescription(MISSING);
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
    await statusSays('Saved.');
    expect(storage.data).toMatchObject({ language: 'German' });
    expect(languageInput()).toBeValid();
    expect(languageInput()).toHaveAccessibleDescription('');
    expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
  });

  it('removes a cleared key', async () => {
    const user = userEvent.setup();
    const storage = await open({
      stored: { apiKey: 'sk-ant-1', apiKeyOpenai: 'sk-proj-2', language: 'German' },
    });

    await user.clear(screen.getByLabelText('Anthropic API key'));
    await user.tab();
    await statusSays('Saved. No Anthropic API key set.');
    expect(storage.data).not.toHaveProperty('apiKey');
    expect(storage.data).toHaveProperty('apiKeyOpenai', 'sk-proj-2');
  });

  it('saves a language picked from the list and shows its label', async () => {
    const user = userEvent.setup();
    const storage = await open({ stored: { apiKey: 'sk-ant-1' } });

    await user.clear(languageInput());
    await user.type(languageInput(), 'deutsch');
    await user.click(screen.getByRole('option', { name: 'German — Deutsch' }));
    await statusSays('Saved.');
    expect(storage.data).toMatchObject({ language: 'German', reasonLanguage: 'English' });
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
    await statusSays('Saved.');
    expect(storage.data).toMatchObject({ language: 'German', reasonLanguage: 'same' });
    expect(reasonInput()).toHaveValue('Same as text');
  });

  it('keeps the stored languages when one names no known language', async () => {
    const user = userEvent.setup();
    const storage = await open({ stored: { apiKey: 'sk-ant-1', language: 'German' } });

    await user.clear(languageInput());
    await user.type(languageInput(), 'Klingon');
    await user.tab();
    await waitFor(() => {
      expect(languageInput()).toHaveAccessibleDescription('Pick a language from the list.');
    });
    expect(languageInput()).toBeInvalid();
    expect(languageInput()).toHaveValue('Klingon');
    expect(storage.data).toMatchObject({ language: 'German', provider: 'anthropic' });

    await user.clear(reasonInput());
    await user.type(reasonInput(), 'Elvish');
    await user.tab();
    await waitFor(() => {
      expect(reasonInput()).toHaveAccessibleDescription('Pick a language from the list.');
    });
    expect(reasonInput()).toBeInvalid();
  });

  it('says so when saving fails', async () => {
    const user = userEvent.setup();
    const storage = memoryStorage();
    vi.spyOn(storage, 'set').mockRejectedValue(new Error('quota'));
    await attachOptions(document, { storage, permissions: fakePermissions(true) });

    await user.type(screen.getByLabelText('Anthropic API key'), 'sk-ant-1');
    await user.tab();
    await statusSays('Could not save the settings.');
  });

  it('runs quick consecutive saves one after another', async () => {
    const user = userEvent.setup();
    const storage = memoryStorage();
    const first = Promise.withResolvers<undefined>();
    const set = vi
      .spyOn(storage, 'set')
      .mockImplementationOnce(async () => first.promise)
      .mockImplementation(async () => Promise.resolve());
    await attachOptions(document, { storage, permissions: fakePermissions(true) });

    await user.selectOptions(providerSelect(), 'OpenAI');
    await user.selectOptions(providerSelect(), 'Anthropic');
    expect(set).toHaveBeenCalledOnce();
    first.resolve(undefined);
    await waitFor(() => {
      expect(set).toHaveBeenCalledTimes(2);
    });
    expect(set).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'anthropic' }));
  });

  it('keeps the page when the form is submitted', async () => {
    const submit = vi.fn<(event: Event) => void>();
    document.addEventListener('submit', submit);
    // A valid form: the required text language is set.
    await open({ stored: { language: 'German' } });

    const form = screen.getByRole('form', { name: 'Settings' });
    if (!(form instanceof HTMLFormElement)) {
      throw new TypeError('not a form');
    }
    form.requestSubmit();
    document.removeEventListener('submit', submit);
    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0]?.[0].defaultPrevented).toBe(true);
  });
});

describe('API access', () => {
  it('hides the grant button while access is granted', async () => {
    await open({ permissions: fakePermissions(true) });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Grant access/u })).not.toBeInTheDocument();
    });
  });

  it('asks for access to the selected provider and reports a refusal', async () => {
    const user = userEvent.setup();
    const permissions = fakePermissions(false);
    await open({ permissions });

    await user.click(
      await screen.findByRole('button', { name: 'Grant access to api.anthropic.com' }),
    );
    expect(permissions.request).toHaveBeenCalledWith({ origins: ['https://api.anthropic.com/*'] });
    await statusSays('Access not granted.');
    expect(
      screen.getByText('Voran needs access to api.anthropic.com to correct text.'),
    ).toBeVisible();

    await user.selectOptions(providerSelect(), 'OpenAI');
    expect(
      await screen.findByRole('button', { name: 'Grant access to api.openai.com' }),
    ).toBeVisible();
  });

  it('hides the grant button once access is granted', async () => {
    const user = userEvent.setup();
    const permissions = fakePermissions(false);
    permissions.request.mockImplementation(async () => {
      permissions.granted = true;
      return Promise.resolve(true);
    });
    await open({ permissions });

    await user.click(await screen.findByRole('button', { name: /Grant access/u }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Grant access/u })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('follows access granted or withdrawn outside the page', async () => {
    const permissions = fakePermissions(true);
    await open({ permissions });

    permissions.change(false);
    expect(await screen.findByRole('button', { name: /Grant access/u })).toBeVisible();
    permissions.change(true);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Grant access/u })).not.toBeInTheDocument();
    });
  });
});
