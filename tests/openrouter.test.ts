import { describe, expect, it, vi } from 'vitest';
import { MODELS } from '../src/constants';
import { CorrectionError, buildSystemPrompt, fixText } from '../src/correction';
import type { Settings } from '../src/languages';
import { SETTINGS, sentRequest } from './helpers';

const OPENROUTER: Settings = { ...SETTINGS, provider: 'openrouter' };
const URL = 'https://openrouter.ai/api/v1/chat/completions';
const UNEXPECTED = 'Unexpected response from OpenRouter.';

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function choice(message: unknown, finishReason: string): unknown {
  return { choices: [{ finish_reason: finishReason, message }] };
}

function functionCall(name: string, args: unknown): unknown {
  return choice(
    {
      role: 'assistant',
      content: 'One verb is wrong.',
      tool_calls: [
        {
          id: 'call_1',
          type: 'function',
          function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
        },
      ],
    },
    'tool_calls',
  );
}

function unchanged(text: string): unknown {
  return functionCall('submit_correction', { segments: [{ text }] });
}

function plainReply(): unknown {
  return choice({ role: 'assistant', content: 'Looks fine.', tool_calls: null }, 'stop');
}

function fetchReturning(...bodies: unknown[]): ReturnType<typeof vi.fn<typeof fetch>> {
  const mock = vi.fn<typeof fetch>();
  for (const body of bodies) {
    mock.mockResolvedValueOnce(body instanceof Response ? body : jsonResponse(body));
  }
  return mock;
}

async function fix(text: string, fetchImpl: typeof fetch): ReturnType<typeof fixText> {
  return fixText(text, 'sk-or-v1-abc', OPENROUTER, fetchImpl);
}

function sentBody(fetchMock: typeof fetch, call = 0): Record<string, unknown> {
  return sentRequest(fetchMock, call).body;
}

describe('fixText with OpenRouter', () => {
  it('sends a Chat Completions request with the correction tool', async () => {
    const segments = [
      { text: 'Die Kinder ' },
      { original: 'spielt', fixed: 'spielen', reason: 'verb agreement' },
      { text: '.' },
    ];
    const fetchMock = fetchReturning(functionCall('submit_correction', { segments }));
    const result = await fix('Die Kinder spielt.', fetchMock);

    expect(result).toStrictEqual({ fixed: 'Die Kinder spielen.', segments });

    const [url, init] = fetchMock.mock.calls[0] ?? [];

    expect(url).toBe(URL);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toStrictEqual({
      'content-type': 'application/json',
      authorization: 'Bearer sk-or-v1-abc',
      'x-openrouter-title': 'Voran',
    });

    const body = sentBody(fetchMock);

    expect(body).toMatchObject({
      model: MODELS.openrouter,
      messages: [
        {
          role: 'system',
          content: [
            {
              type: 'text',
              text: buildSystemPrompt(OPENROUTER),
              cache_control: { type: 'ephemeral' },
            },
          ],
        },
        { role: 'user', content: 'Die Kinder spielt.' },
      ],
      reasoning: { effort: 'low' },
      tool_choice: 'auto',
      parallel_tool_calls: false,
      provider: { data_collection: 'deny', require_parameters: true },
    });
    expect(body['max_tokens']).toBeGreaterThan(18 * 2);
    expect(body['tools']).toMatchObject([
      { type: 'function', function: { name: 'submit_correction' } },
    ]);
    expect(body['tools']).toHaveLength(1);
  });

  it('treats segments without a correction as already correct', async () => {
    const result = await fix('Ich bin müde.', fetchReturning(unchanged('Ich bin müde.')));

    expect(result).toStrictEqual({ fixed: 'Ich bin müde.', segments: [] });
  });

  it('retries once on a plain answer, then rejects instead of calling the text correct', async () => {
    const fetchMock = fetchReturning(plainReply(), plainReply());

    await expect(fix('Gut.', fetchMock)).rejects.toThrow(UNEXPECTED);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('forces the tool call without reasoning on the retry and uses its answer', async () => {
    const fetchMock = fetchReturning(plainReply(), unchanged('Gut.'));

    await expect(fix('Gut.', fetchMock)).resolves.toStrictEqual({ fixed: 'Gut.', segments: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBody(fetchMock)['tool_choice']).toBe('auto');
    expect(sentBody(fetchMock, 1)).toMatchObject({
      tool_choice: 'required',
      reasoning: { enabled: false },
    });
  });

  it.each([
    ['a refusal', choice({ content: null, refusal: 'No.' }, 'stop')],
    ['filtered content', choice({ content: null }, 'content_filter')],
  ])('does not retry %s', async (_label, body) => {
    const fetchMock = fetchReturning(body);

    await expect(fix('a', fetchMock)).rejects.toThrow(UNEXPECTED);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      URL,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('reports output cut off by the token limit', async () => {
    await expect(fix('a', fetchReturning(choice({ content: '' }, 'length')))).rejects.toThrow(
      /too long/u,
    );
  });

  it.each([
    ['non-object body', 'oops'],
    ['missing choices', {}],
    ['empty choices', { choices: [] }],
    ['an error in a 200 reply', { error: { code: 502, message: 'upstream down' } }],
    [
      'an error on the choice',
      { choices: [{ finish_reason: 'error', error: { code: 502 }, message: { content: '' } }] },
    ],
    ['unrelated function', functionCall('other', {})],
    ['a tool call of another type', choice({ tool_calls: [{ type: 'custom' }] }, 'tool_calls')],
  ])('rejects %s', async (_label, body) => {
    const result = fix('a', fetchReturning(body));

    await expect(result).rejects.toBeInstanceOf(CorrectionError);
    await expect(result).rejects.toThrow(UNEXPECTED);
  });

  it('retries invalid arguments JSON once, then rejects', async () => {
    const body = functionCall('submit_correction', '{not json');
    const fetchMock = fetchReturning(body, body);

    await expect(fix('a', fetchMock)).rejects.toThrow(UNEXPECTED);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['sk-or-v1-abc'])('never sends the OpenRouter key %s to OpenAI', async (key) => {
    const fetchMock = fetchReturning();

    await expect(fixText('a', key, { ...SETTINGS, provider: 'openai' }, fetchMock)).rejects.toThrow(
      'This is an OpenRouter API key. Enter your OpenAI key in the extension options.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['sk-proj-abc', 'OpenAI'],
    ['sk-ant-api03-x', 'Anthropic'],
  ])('never sends the key %s to OpenRouter', async (key, company) => {
    const fetchMock = fetchReturning();

    await expect(fixText('a', key, OPENROUTER, fetchMock)).rejects.toThrow(
      `This is an ${company} API key. Enter your OpenRouter key in the extension options.`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains a 402 for an account without credit', async () => {
    const body = { error: { code: 402, message: 'Insufficient credits' } };

    await expect(fix('a', fetchReturning(jsonResponse(body, 402)))).rejects.toThrow(
      'No OpenRouter credit left. Check billing for your API key.',
    );
  });

  it('explains a 403 from moderation', async () => {
    const body = { error: { code: 403, message: 'flagged', metadata: { reasons: ['violence'] } } };

    await expect(fix('a', fetchReturning(jsonResponse(body, 403)))).rejects.toThrow(
      'OpenRouter moderation blocked this text.',
    );
  });

  it('keeps the key message for another 403', async () => {
    await expect(
      fix('a', fetchReturning(jsonResponse({ error: { code: 403 } }, 403))),
    ).rejects.toThrow('API key rejected. Check it in the extension options.');
  });

  it('explains a 404 from routing', async () => {
    const body = { error: { code: 404, message: 'No endpoints found matching your data policy' } };

    await expect(fix('a', fetchReturning(jsonResponse(body, 404)))).rejects.toThrow(
      `OpenRouter found no provider for ${MODELS.openrouter} that matches Voran's privacy rule (no data collection) and your OpenRouter privacy settings.`,
    );
  });

  it('names OpenRouter in server errors', async () => {
    await expect(fix('a', fetchReturning(jsonResponse({}, 503)))).rejects.toThrow(
      'OpenRouter is temporarily unavailable. Try again.',
    );
  });
});
