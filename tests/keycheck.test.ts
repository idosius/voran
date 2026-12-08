import { describe, expect, it, vi } from 'vitest';
import { MODELS } from '../src/constants';
import { checkApiKey } from '../src/keycheck';

function sent(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>): {
  url: unknown;
  init: RequestInit | undefined;
} {
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  return { url, init };
}

function answering(status: number): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(async () => Promise.resolve(Response.json({}, { status })));
}

function failing(error: Error): typeof fetch {
  return vi.fn<typeof fetch>(async () => Promise.reject(error));
}

describe(checkApiKey, () => {
  it('fetches the Anthropic model with the trimmed key', async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('anthropic', ' sk-ant-1 ', fetchMock)).resolves.toStrictEqual({
      ok: true,
      message: 'Your Anthropic key works.',
    });

    const { url, init } = sent(fetchMock);

    expect(url).toBe(`https://api.anthropic.com/v1/models/${MODELS.anthropic}`);
    expect(init?.method).toBe('GET');
    expect(init?.headers).toMatchObject({
      'x-api-key': 'sk-ant-1',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
  });

  it('fetches the OpenAI model with a bearer key', async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('openai', 'sk-proj-2', fetchMock)).resolves.toStrictEqual({
      ok: true,
      message: 'Your OpenAI key works.',
    });

    const { url, init } = sent(fetchMock);

    expect(url).toBe(`https://api.openai.com/v1/models/${MODELS.openai}`);
    expect(init?.headers).toMatchObject({ authorization: 'Bearer sk-proj-2' });
  });

  it('fetches the OpenRouter key details with a bearer key', async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('openrouter', 'sk-or-v1-3', fetchMock)).resolves.toStrictEqual({
      ok: true,
      message: 'Your OpenRouter key works.',
    });

    const { url, init } = sent(fetchMock);

    expect(url).toBe('https://openrouter.ai/api/v1/key');
    expect(init?.headers).toMatchObject({ authorization: 'Bearer sk-or-v1-3' });
  });

  it('refuses an OpenRouter key for OpenAI without sending it', async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('openai', 'sk-or-v1-3', fetchMock)).resolves.toStrictEqual({
      ok: false,
      message:
        'This is an OpenRouter key. Choose OpenRouter as the AI service, or paste an OpenAI key.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains a 402 from OpenRouter as no credit', async () => {
    await expect(checkApiKey('openrouter', 'sk-or-v1-3', answering(402))).resolves.toStrictEqual({
      ok: false,
      message:
        'This key works, but your OpenRouter account has no credit left. Check your billing.',
    });
  });

  it.each([403, 404])('blames the key, not the model, for an OpenRouter %i', async (status) => {
    await expect(checkApiKey('openrouter', 'sk-or-v1-3', answering(status))).resolves.toStrictEqual(
      {
        ok: false,
        message:
          'OpenRouter did not accept this key. Check that it is enabled in your OpenRouter account.',
      },
    );
  });

  it('asks for a key when there is none', async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('openai', '  ', fetchMock)).resolves.toStrictEqual({
      ok: false,
      message: 'Paste your OpenAI API key first.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses the other provider's key without sending it", async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('openai', 'sk-ant-1', fetchMock)).resolves.toStrictEqual({
      ok: false,
      message:
        'This is an Anthropic key. Choose Anthropic as the AI service, or paste an OpenAI key.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a key with characters that cannot be sent', async () => {
    const fetchMock = answering(200);

    await expect(checkApiKey('anthropic', 'sk-ant-ab\u{200B}c', fetchMock)).resolves.toStrictEqual({
      ok: false,
      message:
        'This key contains spaces or characters that do not belong in it. Copy it again from your account.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tells an account without credit from a busy service', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Promise.resolve(Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 })),
    );

    await expect(checkApiKey('openai', 'sk-proj-2', fetchMock)).resolves.toStrictEqual({
      ok: false,
      message: 'This key works, but your OpenAI account has no credit left. Check your billing.',
    });
  });

  it.each([
    [401, 'Anthropic did not accept this key. Check that you copied all of it.'],
    [403, `This key cannot use ${MODELS.anthropic}. Check your Anthropic account.`],
    [404, `This key cannot use ${MODELS.anthropic}. Check your Anthropic account.`],
    [429, 'Anthropic is busy right now. Try again in a moment.'],
    [529, 'Anthropic is not responding right now. Try again later.'],
    [400, 'Anthropic answered with an unexpected error (HTTP 400).'],
  ])('explains HTTP %i', async (status, message) => {
    await expect(checkApiKey('anthropic', 'sk-ant-1', answering(status))).resolves.toStrictEqual({
      ok: false,
      message,
    });
  });

  it('explains a timeout and a network error', async () => {
    await expect(
      checkApiKey('anthropic', 'sk-ant-1', failing(new DOMException('slow', 'TimeoutError'))),
    ).resolves.toStrictEqual({
      ok: false,
      message: 'Anthropic took too long to answer. Try again.',
    });
    await expect(
      checkApiKey('anthropic', 'sk-ant-1', failing(new TypeError('Failed to fetch'))),
    ).resolves.toStrictEqual({
      ok: false,
      message: 'Could not reach Anthropic. Check your internet connection.',
    });
  });
});
