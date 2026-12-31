import { describe, expect, it, vi } from 'vitest';
import { createFixCache } from '../src/cache';
import { CorrectionError, type fixText } from '../src/correction';
import {
  type MessageEventApi,
  type RequestActions,
  type TabsApi,
  createFixHandler,
  listenForRequests,
  sendStart,
} from '../src/fixhandler';
import type { FixResponse, FixResult, StartMessage } from '../src/messages';
import type { PermissionsApi } from '../src/permissions';
import { fakePermissions, memoryStorage } from './helpers';

const corrected: FixResult = {
  fixed: 'Hello.',
  segments: [{ original: 'Helo', fixed: 'Hello', reason: 'spelling' }, { text: '.' }],
};

type Fix = typeof fixText;

function handler(
  stored: Record<string, unknown>,
  options: { permissions?: PermissionsApi; fix?: Fix } = {},
): { handle: ReturnType<typeof createFixHandler>; fix: Fix } {
  const fix = options.fix ?? vi.fn<Fix>(async () => Promise.resolve(corrected));
  const handle = createFixHandler({
    // A text language is required; tests that need it missing override it.
    storage: memoryStorage({ language: 'English', ...stored }),
    permissions: options.permissions ?? fakePermissions(true).api,
    cache: createFixCache(memoryStorage()),
    fix,
  });
  return { handle, fix };
}

function failingWith(error: Error): Fix {
  return vi.fn<Fix>(async () => Promise.reject(error));
}

describe(createFixHandler, () => {
  it('asks for the options page when no key is stored', async () => {
    const { handle, fix } = handler({});

    await expect(handle('Helo.')).resolves.toStrictEqual({
      ok: false,
      error: 'No Anthropic API key set.',
      needsOptions: true,
    });
    expect(fix).not.toHaveBeenCalled();
  });

  it('treats an empty key as missing and names the selected provider', async () => {
    const { handle } = handler({ provider: 'openai', apiKey: 'sk-ant-1', apiKeyOpenai: '' });

    await expect(handle('Helo.')).resolves.toMatchObject({
      error: 'No OpenAI API key set.',
      needsOptions: true,
    });
  });

  it.each([
    ['missing', undefined],
    ['unknown', 'Klingon'],
  ])('asks for the options page when the text language is %s', async (_label, language) => {
    const { handle, fix } = handler({ apiKey: 'sk-ant-1', language });

    await expect(handle('Helo.')).resolves.toStrictEqual({
      ok: false,
      error: 'No text language set.',
      needsOptions: true,
    });
    expect(fix).not.toHaveBeenCalled();
  });

  it('corrects with the Anthropic key and the stored settings', async () => {
    const { handle, fix } = handler({
      apiKey: 'sk-ant-1',
      language: 'German',
      reasonLanguage: 'English',
    });

    await expect(handle('Helo.')).resolves.toStrictEqual({ ok: true, result: corrected });
    expect(fix).toHaveBeenCalledWith('Helo.', 'sk-ant-1', {
      provider: 'anthropic',
      language: 'German',
      reasonLanguage: 'English',
    });
  });

  it('uses the key stored for OpenAI when OpenAI is selected', async () => {
    const { handle, fix } = handler({
      provider: 'openai',
      apiKey: 'sk-ant-1',
      apiKeyOpenai: 'sk-proj-2',
    });
    await handle('Helo.');

    expect(fix).toHaveBeenCalledWith(
      'Helo.',
      'sk-proj-2',
      expect.objectContaining({ provider: 'openai' }),
    );
  });

  it('uses the key stored for OpenRouter when OpenRouter is selected', async () => {
    const { handle, fix } = handler({
      provider: 'openrouter',
      apiKeyOpenai: 'sk-proj-2',
      apiKeyOpenrouter: 'sk-or-v1-3',
    });
    await handle('Helo.');

    expect(fix).toHaveBeenCalledWith(
      'Helo.',
      'sk-or-v1-3',
      expect.objectContaining({ provider: 'openrouter' }),
    );
  });

  it('asks for the options page when API access is withheld', async () => {
    const { handle, fix } = handler(
      { apiKey: 'sk-ant-1' },
      { permissions: fakePermissions(false).api },
    );

    await expect(handle('Helo.')).resolves.toStrictEqual({
      ok: false,
      error: 'Voran has no access to api.anthropic.com. Grant it on the options page.',
      needsOptions: true,
    });
    expect(fix).not.toHaveBeenCalled();
  });

  it('does not check access for text without letters', async () => {
    const permissions = fakePermissions(false);
    const { handle } = handler(
      { apiKey: 'sk-ant-1' },
      {
        permissions: permissions.api,
        fix: failingWith(new CorrectionError('Nothing to correct.')),
      },
    );

    await expect(handle('123')).resolves.toStrictEqual({
      ok: false,
      error: 'Nothing to correct.',
      needsOptions: false,
    });
    expect(permissions.contains).not.toHaveBeenCalled();
  });

  it('serves a repeated request from the cache without checking access again', async () => {
    const permissions = fakePermissions(true);
    const { handle, fix } = handler({ apiKey: 'sk-ant-1' }, { permissions: permissions.api });
    await handle('Helo.');

    await expect(handle('Helo.')).resolves.toStrictEqual({ ok: true, result: corrected });
    expect(fix).toHaveBeenCalledExactlyOnceWith('Helo.', 'sk-ant-1', expect.anything());
    expect(permissions.contains).toHaveBeenCalledExactlyOnceWith({
      origins: ['https://api.anthropic.com/*'],
    });
  });

  it('passes a correction error message through', async () => {
    const { handle } = handler(
      { apiKey: 'sk-ant-1' },
      { fix: failingWith(new CorrectionError('Rate limited. Try again in a moment.')) },
    );

    await expect(handle('Helo.')).resolves.toStrictEqual({
      ok: false,
      error: 'Rate limited. Try again in a moment.',
      needsOptions: false,
    });
  });

  it('hides the details of an unexpected error', async () => {
    const { handle } = handler({ apiKey: 'sk-ant-1' }, { fix: failingWith(new Error('boom')) });

    await expect(handle('Helo.')).resolves.toStrictEqual({
      ok: false,
      error: 'Unexpected error.',
      needsOptions: false,
    });
  });
});

function fakeTabs(sendMessage: TabsApi['sendMessage']): {
  tabs: TabsApi;
  sendMessage: ReturnType<typeof vi.fn<TabsApi['sendMessage']>>;
  injectContentScript: ReturnType<typeof vi.fn<TabsApi['injectContentScript']>>;
} {
  const send = vi.fn<typeof sendMessage>(sendMessage);
  const inject = vi.fn<TabsApi['injectContentScript']>(async () => Promise.resolve());
  return {
    tabs: { sendMessage: send, injectContentScript: inject },
    sendMessage: send,
    injectContentScript: inject,
  };
}

describe(sendStart, () => {
  const message: StartMessage = { type: 'voran:start', selectionText: 'Helo' };

  it('sends the message to the clicked frame', async () => {
    const fake = fakeTabs(async () => Promise.resolve());
    await sendStart(fake.tabs, 7, 3, message);

    expect(fake.sendMessage).toHaveBeenCalledExactlyOnceWith(7, message, 3);
    expect(fake.injectContentScript).not.toHaveBeenCalled();
  });

  it('injects the content script into a tab that predates install, then resends', async () => {
    const fake = fakeTabs(async () => Promise.resolve());
    fake.sendMessage.mockRejectedValueOnce(
      new Error('Could not establish connection. Receiving end does not exist.'),
    );
    await sendStart(fake.tabs, 7, 3, message);

    expect(fake.injectContentScript).toHaveBeenCalledExactlyOnceWith(7, 3);
    expect(fake.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('rethrows other errors without injecting', async () => {
    const fake = fakeTabs(async () => Promise.reject(new Error('Cannot access a chrome:// URL')));

    await expect(sendStart(fake.tabs, 7, 0, message)).rejects.toThrow('chrome://');
    expect(fake.injectContentScript).not.toHaveBeenCalled();
  });

  it('rethrows a rejection that only looks like an Error', async () => {
    // Not an Error instance, so its message is not trusted.
    const lookalike: unknown = { message: 'Receiving end does not exist.' };
    const fake = fakeTabs(async () => Promise.resolve());
    fake.sendMessage.mockRejectedValue(lookalike);

    await expect(sendStart(fake.tabs, 7, 0, message)).rejects.toBe(lookalike);
    expect(fake.injectContentScript).not.toHaveBeenCalled();
  });
});

describe(listenForRequests, () => {
  const response: FixResponse = { ok: true, result: corrected };

  // Registers the listener on a fake event and delivers one message to it.
  function deliver(message: unknown): {
    reply: Promise<FixResponse> | undefined;
    fix: RequestActions['fix'];
    openOptions: RequestActions['openOptions'];
  } {
    const addListener = vi.fn<MessageEventApi['addListener']>();
    const fix = vi.fn<RequestActions['fix']>(async () => Promise.resolve(response));
    const openOptions = vi.fn<RequestActions['openOptions']>();
    listenForRequests({ addListener }, { fix, openOptions });
    const reply = addListener.mock.calls[0]?.[0](message);
    return { reply, fix, openOptions };
  }

  it('replies to a fix request with the promised response', async () => {
    const { reply, fix, openOptions } = deliver({ type: 'voran:fix', text: 'Helo.' });

    expect(reply).toBeInstanceOf(Promise);
    await expect(reply).resolves.toStrictEqual(response);
    expect(fix).toHaveBeenCalledExactlyOnceWith('Helo.');
    expect(openOptions).not.toHaveBeenCalled();
  });

  it('opens the options page without a reply', () => {
    const { reply, fix, openOptions } = deliver({ type: 'voran:open-options' });

    expect(reply).toBeUndefined();
    expect(openOptions).toHaveBeenCalledExactlyOnceWith();
    expect(fix).not.toHaveBeenCalled();
  });

  it.each([
    ['of an unknown type', { type: 'other' }],
    ['without its text', { type: 'voran:fix' }],
    ['that is not an object', 'voran:fix'],
  ])('ignores a message %s', (_label, message) => {
    const { reply, fix, openOptions } = deliver(message);

    expect(reply).toBeUndefined();
    expect(fix).not.toHaveBeenCalled();
    expect(openOptions).not.toHaveBeenCalled();
  });
});
