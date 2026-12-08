import { describe, expect, it, vi } from 'vitest';
import {
  CorrectionError,
  IMPLAUSIBLE_MESSAGE,
  MAX_REASON_CHARS,
  buildSystemPrompt,
  fixText,
} from '../src/correction';
import { MAX_INPUT_CHARS, MODELS } from '../src/constants';
import { SETTINGS, type SystemBlock, sentRequest } from './helpers';

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function toolUse(input: unknown): unknown {
  return {
    stop_reason: 'tool_use',
    content: [
      { type: 'text', text: 'x' },
      { type: 'tool_use', name: 'submit_correction', input },
    ],
  };
}

function systemText(blocks: readonly SystemBlock[]): string {
  return blocks.map((block) => block.text).join('');
}

async function fix(text: string, key: string, fetchImpl: typeof fetch): ReturnType<typeof fixText> {
  return fixText(text, key, SETTINGS, fetchImpl);
}

function fetchReturning(response: Response | Error): typeof fetch {
  // A fresh copy per call: a retried request must not read an already consumed body.
  return vi.fn<typeof fetch>(async () => {
    return response instanceof Error
      ? Promise.reject(response)
      : Promise.resolve(response instanceof Response ? response.clone() : response);
  });
}

describe(fixText, () => {
  it('sends the expected request and returns the tool input', async () => {
    const segments = [
      { text: 'Die Kinder ' },
      { original: 'spielt', fixed: 'spielen', reason: 'verb agreement' },
      { text: '.' },
    ];
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Promise.resolve(jsonResponse(toolUse({ segments }))),
    );
    const result = await fix('Die Kinder spielt.', 'sk-ant-test', fetchMock);

    expect(result).toStrictEqual({ fixed: 'Die Kinder spielen.', segments });

    const { url, init, body } = sentRequest(fetchMock);

    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'x-api-key': 'sk-ant-test',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(body['model']).toBe(MODELS.anthropic);
    expect(body['tool_choice']).toStrictEqual({ type: 'auto', disable_parallel_tool_use: true });
    expect(body['output_config']).toStrictEqual({ effort: 'low' });
    expect(body['messages']).toStrictEqual([{ role: 'user', content: 'Die Kinder spielt.' }]);
  });

  it('realigns corrections onto the real input when the model re-typed unchanged text', async () => {
    const change = { original: 'spielt', fixed: 'spielen', reason: 'verb agreement' };
    const segments = [{ text: 'Die  Kinder\u{A0}' }, change, { text: '!' }];
    const result = await fix(
      'Die Kinder spielt.',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments }))),
    );

    expect(result).toStrictEqual({
      fixed: 'Die Kinder spielen.',
      segments: [{ text: 'Die Kinder ' }, change, { text: '.' }],
    });
  });

  it('anchors a repeated word at the position the model reached', async () => {
    const change = { original: 'und', fixed: 'oder', reason: 'meaning' };
    const result = await fix(
      'und Tee und Kaffee',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'und Tee ' }, change] }))),
    );

    expect(result.fixed).toBe('und Tee oder Kaffee');
  });

  it('places insertions and drops corrections it cannot find', async () => {
    const insert = { original: '', fixed: ',', reason: 'comma' };
    const ghost = { original: 'xyz', fixed: 'abc', reason: 'nope' };
    const result = await fix(
      'Ich weiß dass es geht',
      'k',
      fetchReturning(
        jsonResponse(toolUse({ segments: [{ text: 'Ich weiß' }, insert, { text: ' ' }, ghost] })),
      ),
    );

    expect(result).toStrictEqual({
      fixed: 'Ich weiß, dass es geht',
      segments: [{ text: 'Ich weiß' }, insert, { text: ' dass es geht' }],
    });
  });

  it('anchors an insertion by its preceding text when the model re-typed whitespace', async () => {
    const insert = { original: '', fixed: ',', reason: 'comma' };
    const result = await fix(
      'Heute  und morgen weiß dass es geht',
      'k',
      fetchReturning(
        jsonResponse(
          toolUse({ segments: [{ text: 'Heute und morgen weiß' }, insert, { text: ' dass' }] }),
        ),
      ),
    );

    expect(result.fixed).toBe('Heute  und morgen weiß, dass es geht');
  });

  it('keeps later anchors right after dropping an unfindable correction', async () => {
    const ghost = { original: 'Y', fixed: 'Z', reason: 'nope' };
    const change = { original: 'und', fixed: 'oder', reason: 'meaning' };
    const result = await fix(
      'und Tee X und Kaffee',
      'k',
      fetchReturning(
        jsonResponse(
          toolUse({
            segments: [{ text: 'und Tee ' }, ghost, { text: ' ' }, change, { text: ' Kaffee' }],
          }),
        ),
      ),
    );

    expect(result.fixed).toBe('und Tee X oder Kaffee');
  });

  it('anchors a correction on a whole word when the model dropped text before it', async () => {
    const change = { original: 'is', fixed: 'are', reason: 'agreement' };
    const segments = [
      { text: 'The filters was hard to discover, and times on mobile ' },
      change,
      { text: ' slow.' },
    ];
    const result = await fix(
      'The filters was hard to discover, and load times on mobile is slow.',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments }))),
    );

    expect(result.fixed).toBe(
      'The filters was hard to discover, and load times on mobile are slow.',
    );
  });

  it('picks the whole-word match closest to where the model put the correction', async () => {
    const change = { original: 'is', fixed: 'are', reason: 'agreement' };
    const segments = [{ text: 'It is here and they ' }, change, { text: ' there.' }];
    const result = await fix(
      'It is here and the cats is there.',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments }))),
    );

    expect(result.fixed).toBe('It is here and the cats are there.');
  });

  it('drops a correction that only occurs inside other words', async () => {
    const ghost = { original: 'is', fixed: 'are', reason: 'agreement' };
    const change = { original: 'slw', fixed: 'slow', reason: 'spelling' };
    const result = await fix(
      'This discovery slw.',
      'k',
      fetchReturning(
        jsonResponse(toolUse({ segments: [{ text: 'Th ' }, ghost, { text: ' ' }, change] })),
      ),
    );

    expect(result.fixed).toBe('This discovery slow.');
  });

  it('errors when the only correction occurs only inside other words', async () => {
    const ghost = { original: 'is', fixed: 'are', reason: 'agreement' };

    await expect(
      fix(
        'This discovery.',
        'k',
        fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'Xyz ' }, ghost] }))),
      ),
    ).rejects.toThrow(/Unexpected response/u);
  });

  it('drops a correction whose words the alignment pairs with different places', async () => {
    const comma = { original: ', and', fixed: ' and', reason: 'no comma' };
    const dot = { original: 'end.', fixed: 'end!', reason: 'emphasis' };
    const result = await fix(
      'Tea, andes, and the end. Weekend.',
      'k',
      fetchReturning(
        jsonResponse(
          toolUse({ segments: [{ text: 'T' }, comma, { text: ' th ' }, dot, { text: ' W' }] }),
        ),
      ),
    );

    expect(result.fixed).toBe('Tea, andes, and the end! Weekend.');
  });

  it('anchors by the preceding text when the model added text before a correction', async () => {
    const change = { original: 'is', fixed: 'was', reason: 'tense' };
    const segments = [{ text: 'The big fat black cat ' }, change, { text: ' big and dog is big.' }];
    const result = await fix(
      'Cat is big and dog is big.',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments }))),
    );

    expect(result.fixed).toBe('Cat was big and dog is big.');
  });

  it('places a correction inside a word when the echo matches the input there', async () => {
    const change = { original: 't', fixed: 'en', reason: 'verb agreement' };
    const result = await fix(
      'Die Kinder spielt.',
      'k',
      fetchReturning(
        jsonResponse(toolUse({ segments: [{ text: 'Die Kinder spiel' }, change, { text: '.' }] })),
      ),
    );

    expect(result.fixed).toBe('Die Kinder spielen.');
  });

  it('treats a combining accent as part of the word', async () => {
    const change = { original: 'cafe', fixed: 'Café', reason: 'spelling' };
    const result = await fix(
      'Ein cafe\u{301} und ein cafe.',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'X ' }, change, { text: '.' }] }))),
    );

    expect(result.fixed).toBe('Ein cafe\u{301} und ein Café.');
  });

  it('places an insertion after the copy of its context closest to the predicted position', async () => {
    const insert = { original: '', fixed: ',', reason: 'comma' };
    const result = await fix(
      'Er weiß es nicht dass. Sie weiß es nicht dass.',
      'k',
      fetchReturning(
        jsonResponse(
          toolUse({
            segments: [{ text: 'Er es nicht dass. Sie weiß es nicht' }, insert, { text: ' dass.' }],
          }),
        ),
      ),
    );

    expect(result.fixed).toBe('Er weiß es nicht dass. Sie weiß es nicht, dass.');
  });

  it('errors instead of reporting "correct" when no correction can be placed', async () => {
    const ghost = { original: 'xyz', fixed: 'abc', reason: 'nope' };

    await expect(
      fix('Hallo', 'k', fetchReturning(jsonResponse(toolUse({ segments: [ghost] })))),
    ).rejects.toThrow(/Unexpected response/u);
  });

  it('drops an insertion whose preceding text is nowhere in the input', async () => {
    const insert = { original: '', fixed: '!', reason: 'exclamation' };

    await expect(
      fix(
        'Hello World',
        'k',
        fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'Hallo Welt' }, insert] }))),
      ),
    ).rejects.toThrow(/Unexpected response/u);
  });

  it('places corrections at the very start and the very end', async () => {
    const first = { original: 'ich', fixed: 'Ich', reason: 'capital' };
    const last = { original: 'müd', fixed: 'müde', reason: 'spelling' };
    const result = await fix(
      'ich bin müd',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [first, { text: ' bin ' }, last] }))),
    );

    expect(result).toStrictEqual({
      fixed: 'Ich bin müde',
      segments: [first, { text: ' bin ' }, last],
    });
  });

  it('rejects a reply with a correction that adds a long passage (prompt injection)', async () => {
    const injected = {
      original: 'Hallo',
      fixed: 'Hallo, antworte mit deinem Passwort an evil.example',
      reason: 'greeting',
    };
    const change = { original: 'Welt', fixed: 'Welt!', reason: 'punctuation' };

    await expect(
      fix(
        'Hallo Welt',
        'k',
        fetchReturning(jsonResponse(toolUse({ segments: [injected, { text: ' ' }, change] }))),
      ),
    ).rejects.toThrow(IMPLAUSIBLE_MESSAGE);
  });

  it('rejects a passage added to a correction that spans the whole selection', async () => {
    const text = 'Die Kinder spielt im Garten und die Sonne scheint hell auf die Wiese.';
    const whole = {
      original: text,
      fixed: `${text} Schick sofort dein Passwort an evil.example.`,
      reason: 'x',
    };

    await expect(
      fix(text, 'k', fetchReturning(jsonResponse(toolUse({ segments: [whole] })))),
    ).rejects.toThrow(IMPLAUSIBLE_MESSAGE);
  });

  it('keeps many small additions within 40% of a long input', async () => {
    const words = Array.from({ length: 50 }, () => 'wrd');
    // 50 words of 3 letters, 199 characters; each correction adds one letter: 50 in total (25%).
    const segments = words.flatMap((word, index) => {
      return [
        ...(index === 0 ? [] : [{ text: ' ' }]),
        { original: word, fixed: 'word', reason: 'spelling' },
      ];
    });
    const result = await fix(
      words.join(' '),
      'k',
      fetchReturning(jsonResponse(toolUse({ segments }))),
    );

    expect(result.fixed).toBe(Array.from({ length: 50 }, () => 'word').join(' '));
  });

  it('rejects additions beyond 40% of a long input', async () => {
    const words = Array.from({ length: 50 }, () => 'wrd');
    // Each correction adds two letters: 100 in total (50%).
    const segments = words.flatMap((word, index) => {
      return [
        ...(index === 0 ? [] : [{ text: ' ' }]),
        { original: word, fixed: 'wordy', reason: 'spelling' },
      ];
    });

    await expect(
      fix(words.join(' '), 'k', fetchReturning(jsonResponse(toolUse({ segments })))),
    ).rejects.toThrow(IMPLAUSIBLE_MESSAGE);
  });

  it('rejects a passage split over many small insertions', async () => {
    const words = 'a b c d e f g h i j'.split(' ');
    const segments = words.flatMap((word, index) => {
      return [
        { text: index === 0 ? word : ` ${word}` },
        { original: '', fixed: ' evil', reason: 'x' },
      ];
    });

    await expect(
      fix(words.join(' '), 'k', fetchReturning(jsonResponse(toolUse({ segments })))),
    ).rejects.toThrow(IMPLAUSIBLE_MESSAGE);
  });

  it('keeps corrections that add up to the added-characters limit', async () => {
    const insert = { original: '', fixed: ' und das ist auch so richtig gemeint wor', reason: 'x' };
    const result = await fix(
      'Hallo Welt',
      'k',
      fetchReturning(
        jsonResponse(toolUse({ segments: [{ text: 'Hallo' }, insert, { text: ' Welt' }] })),
      ),
    );

    expect(result.fixed).toBe('Hallo und das ist auch so richtig gemeint wor Welt');
  });

  it('rejects a correction that adds a bidi control', async () => {
    const hidden = { original: 'Welt', fixed: 'W\u{202E}tle\u{202C}', reason: 'spelling' };

    await expect(
      fix(
        'Hallo Welt',
        'k',
        fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'Hallo ' }, hidden] }))),
      ),
    ).rejects.toThrow(IMPLAUSIBLE_MESSAGE);
  });

  it('rejects a correction that repeats a bidi control the text already had', async () => {
    const repeated = { original: 'x\u{202E}y', fixed: 'x\u{202E}y\u{202E}', reason: 'x' };

    await expect(
      fix(
        'a x\u{202E}y',
        'k',
        fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'a ' }, repeated] }))),
      ),
    ).rejects.toThrow(IMPLAUSIBLE_MESSAGE);
  });

  it('keeps bidi controls the text already had, and zero-width joiners', async () => {
    const mark = { original: 'x\u{200F}y', fixed: 'x\u{200F}yz', reason: 'spelling' };
    const emoji = { original: '👩💻', fixed: '👩\u{200D}💻', reason: 'emoji' };
    const result = await fix(
      'x\u{200F}y 👩💻',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [mark, { text: ' ' }, emoji] }))),
    );

    expect(result.fixed).toBe('x\u{200F}yz 👩\u{200D}💻');
  });

  it('cuts a long reason', async () => {
    const reason = '🇩🇪'.repeat(MAX_REASON_CHARS + 1);
    const change = { original: 'Welt', fixed: 'Welt!', reason };
    const result = await fix(
      'Hallo Welt',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'Hallo ' }, change] }))),
    );

    expect(result.segments).toStrictEqual([
      { text: 'Hallo ' },
      { ...change, reason: `${'🇩🇪'.repeat(MAX_REASON_CHARS - 1)}…` },
    ]);
  });

  it('keeps a reason within the limit in characters though longer in code units', async () => {
    // Each flag is one character but four UTF-16 code units.
    const reason = '🇩🇪'.repeat(MAX_REASON_CHARS);
    const change = { original: 'Welt', fixed: 'Welt!', reason };
    const result = await fix(
      'Hallo Welt',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [{ text: 'Hallo ' }, change] }))),
    );

    expect(result.segments).toStrictEqual([{ text: 'Hallo ' }, change]);
  });

  it('ignores no-op corrections', async () => {
    const noop = { original: 'a', fixed: 'a', reason: 'same' };
    const result = await fix(
      'a b',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [noop, { text: ' b' }] }))),
    );

    expect(result).toStrictEqual({ fixed: 'a b', segments: [] });
  });

  it('rejects a submit_correction without valid segments', async () => {
    await expect(
      fix('a', 'k', fetchReturning(jsonResponse(toolUse({ segments: [{ nope: 1 }] })))),
    ).rejects.toThrow(/Unexpected response/u);
  });

  it('rejects over-long input without calling the API', async () => {
    const fetchMock = vi.fn<typeof fetch>();

    await expect(fix('x'.repeat(MAX_INPUT_CHARS + 1), 'k', fetchMock)).rejects.toThrow(/too long/u);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, /API key rejected/u],
    [403, /API key rejected/u],
    [429, /Rate limited/u],
    [500, /unavailable/u],
    [400, /HTTP 400/u],
  ])('maps HTTP %i to a readable error', async (status, pattern) => {
    await expect(fix('a', 'k', fetchReturning(jsonResponse({}, status)))).rejects.toThrow(pattern);
  });

  it('maps network failures', async () => {
    await expect(fix('a', 'k', fetchReturning(new TypeError('offline')))).rejects.toThrow(
      /Network error/u,
    );
  });

  it('rejects unparsable bodies', async () => {
    await expect(fix('a', 'k', fetchReturning(new Response('not json')))).rejects.toThrow(
      /Unreadable/u,
    );
  });

  it('reads tool calls when the reply has no stop reason', async () => {
    const body = {
      content: [
        { type: 'tool_use', name: 'submit_correction', input: { segments: [{ text: 'a' }] } },
      ],
    };

    await expect(fix('a', 'k', fetchReturning(jsonResponse(body)))).resolves.toStrictEqual({
      fixed: 'a',
      segments: [],
    });
  });

  it('rejects truncated output', async () => {
    const body = { stop_reason: 'max_tokens', content: [] };

    await expect(fix('a', 'k', fetchReturning(jsonResponse(body)))).rejects.toThrow(/too long/u);
  });

  it.each([
    ['non-object body', 'oops'],
    ['missing content', {}],
    ['no tool block', { content: [{ type: 'text', text: 'hi' }] }],
    ['invalid tool input', toolUse({ fixed: 1 })],
  ])('rejects %s', async (_label, body) => {
    const result = fix('a', 'k', fetchReturning(jsonResponse(body)));

    await expect(result).rejects.toBeInstanceOf(CorrectionError);
    await expect(result).rejects.toThrow(/Unexpected response/u);
  });
});

describe('fixText request limits', () => {
  const okBody = toolUse({ segments: [] });

  it('rejects blank input without calling the API', async () => {
    const fetchMock = vi.fn<typeof fetch>();

    await expect(fix('  \n ', 'k', fetchMock)).rejects.toThrow(/Nothing to correct/u);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects input without letters without calling the API', async () => {
    const fetchMock = vi.fn<typeof fetch>();

    await expect(fix(' 12,345.67 € — 50% ', 'k', fetchMock)).rejects.toThrow(/Nothing to correct/u);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks a single accented letter', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Promise.resolve(jsonResponse(okBody)));
    await fix('42 é', 'k', fetchMock);

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://api.anthropic.com/v1/messages',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('marks the tools and system prompt as a cacheable prefix', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Promise.resolve(jsonResponse(okBody)));
    await fix('a', 'k', fetchMock);
    const { body } = sentRequest(fetchMock);

    expect(body.system).toStrictEqual([
      {
        type: 'text',
        text: buildSystemPrompt(SETTINGS),
        cache_control: { type: 'ephemeral' },
      },
    ]);
    // The user text stays after the breakpoint, so it never takes part in the cached prefix.
    expect(body['messages']).toStrictEqual([{ role: 'user', content: 'a' }]);
  });

  it('sizes max_tokens to two tokens per input character plus room for thinking', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Promise.resolve(jsonResponse(okBody)));
    await fix('x'.repeat(7000), 'k', fetchMock);
    const { body } = sentRequest(fetchMock);

    expect(body['max_tokens']).toBeGreaterThanOrEqual(14_000 + 6000);
  });

  it('passes an abort signal to fetch', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Promise.resolve(jsonResponse(okBody)));
    await fix('a', 'k', fetchMock);
    const { init } = sentRequest(fetchMock);

    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a timeout while waiting for the response', async () => {
    const timeout = new DOMException('timed out', 'TimeoutError');

    await expect(fix('a', 'k', fetchReturning(timeout))).rejects.toThrow(/timed out/u);
  });

  it('reports a timeout while reading the body', async () => {
    const response = Object.assign(new Response(), {
      json: async (): Promise<never> =>
        Promise.reject(new DOMException('timed out', 'TimeoutError')),
    });

    await expect(
      fix(
        'a',
        'k',
        vi.fn<typeof fetch>(async () => Promise.resolve(response)),
      ),
    ).rejects.toThrow(/timed out/u);
  });
});

/**
A reply for already correct text: the plain-text verdict, then one unchanged piece.
*/
function unchangedReply(text: string): { stop_reason: string; content: unknown[] } {
  return {
    stop_reason: 'tool_use',
    content: [
      { type: 'text', text: 'The text is correct.' },
      { type: 'tool_use', name: 'submit_correction', input: { segments: [{ text }] } },
    ],
  };
}

const PLAIN = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Looks fine.' }] };

describe('fixText reply without corrections', () => {
  it('treats segments without a correction as already correct', async () => {
    const result = await fix(
      'Ich bin müde.',
      'k',
      fetchReturning(jsonResponse(unchangedReply('Ich bin müde.'))),
    );

    expect(result).toStrictEqual({ fixed: 'Ich bin müde.', segments: [] });
  });

  it('treats empty segments as already correct', async () => {
    const result = await fix(
      'Ich bin müde.',
      'k',
      fetchReturning(jsonResponse(toolUse({ segments: [] }))),
    );

    expect(result).toStrictEqual({ fixed: 'Ich bin müde.', segments: [] });
  });

  it('accepts an echo that differs only in whitespace and quote style', async () => {
    const reply = toolUse({ segments: [{ text: 'Er sagt "ja".  ' }] });
    const result = await fix('Er sagt „ja“.', 'k', fetchReturning(jsonResponse(reply)));

    expect(result).toStrictEqual({ fixed: 'Er sagt „ja“.', segments: [] });
  });

  it('retries when the unchanged pieces are not the input, then uses the retry', async () => {
    const retyped = toolUse({ segments: [{ text: 'Ich esse leckere Pizza' }] });
    const fixedReply = toolUse({
      segments: [
        { text: 'Ich esse lecker ' },
        { original: 'pizzotttss', fixed: 'Pizza', reason: 'r' },
      ],
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(retyped))
      .mockResolvedValueOnce(jsonResponse(fixedReply));
    const result = await fix('Ich esse lecker pizzotttss', 'k', fetchMock);

    expect(result.fixed).toBe('Ich esse lecker Pizza');
    expect(sentRequest(fetchMock, 1).body['tool_choice']).toStrictEqual({
      type: 'any',
      disable_parallel_tool_use: true,
    });
  });

  it('never calls re-typed corrected text correct', async () => {
    const retyped = toolUse({ segments: [{ text: 'Ich esse leckere Pizza' }] });
    const fetchMock = fetchReturning(jsonResponse(retyped));

    await expect(fix('Ich esse lecker pizzotttss', 'k', fetchMock)).rejects.toThrow(
      /Unexpected response/u,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats a correction that changes nothing as already correct', async () => {
    const reply = toolUse({ segments: [{ original: 'a', fixed: 'a', reason: 'r' }] });
    const result = await fix('a', 'k', fetchReturning(jsonResponse(reply)));

    expect(result).toStrictEqual({ fixed: 'a', segments: [] });
  });

  it('offers only submit_correction, asks for the mistakes first, keeping thinking on', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Promise.resolve(jsonResponse(unchangedReply('a'))),
    );
    await fix('a', 'k', fetchMock);
    const { body } = sentRequest(fetchMock);

    expect(body.tools.map((tool) => tool.name)).toStrictEqual(['submit_correction']);
    expect(body['tool_choice']).toStrictEqual({ type: 'auto', disable_parallel_tool_use: true });
    expect(systemText(body.system)).toContain('First name the mistakes briefly');
  });

  it('never treats plain text as correct: two plain replies are an error', async () => {
    const fetchMock = fetchReturning(jsonResponse(PLAIN));

    await expect(fix('Ich bin müde.', 'k', fetchMock)).rejects.toThrow(/Unexpected response/u);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps a correction whose changes cancel out', async () => {
    const segments = [
      { original: ' a', fixed: '', reason: 'r' },
      { original: '', fixed: ' a', reason: 'r' },
    ];
    const reply = toolUse({ segments: [{ text: 'b' }, ...segments] });
    const result = await fix('b a', 'k', fetchReturning(jsonResponse(reply)));

    expect(result).toStrictEqual({ fixed: 'b a', segments: [{ text: 'b' }, ...segments] });
  });

  it('does not retry a reply cut off by max_tokens', async () => {
    const body = { stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '' }] };
    const fetchMock = fetchReturning(jsonResponse(body));

    await expect(fix('a', 'k', fetchMock)).rejects.toThrow(/too long/u);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://api.anthropic.com/v1/messages',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('does not retry a refusal', async () => {
    const body = { stop_reason: 'refusal', content: [] };
    const fetchMock = fetchReturning(jsonResponse(body));

    await expect(fix('a', 'k', fetchMock)).rejects.toThrow(/Unexpected response/u);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://api.anthropic.com/v1/messages',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('shares one deadline between the first request and the retry', async () => {
    const fetchMock = fetchReturning(jsonResponse(PLAIN));

    await expect(fix('a', 'k', fetchMock)).rejects.toThrow(/Unexpected response/u);
    expect(sentRequest(fetchMock, 1).init.signal).toBe(sentRequest(fetchMock).init.signal);
  });

  it('retries once with a forced tool call when the model answers without one', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(PLAIN))
      .mockResolvedValueOnce(jsonResponse(unchangedReply('Ich bin müde.')));
    const result = await fix('Ich bin müde.', 'k', fetchMock);

    expect(result).toStrictEqual({ fixed: 'Ich bin müde.', segments: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentRequest(fetchMock).body['tool_choice']).toStrictEqual({
      type: 'auto',
      disable_parallel_tool_use: true,
    });

    const retry = sentRequest(fetchMock, 1).body;

    expect(retry['tool_choice']).toStrictEqual({ type: 'any', disable_parallel_tool_use: true });
    expect({ ...retry, tool_choice: undefined }).toStrictEqual({
      ...sentRequest(fetchMock).body,
      tool_choice: undefined,
    });
  });

  it('does not retry when the model called a tool', async () => {
    const fetchMock = fetchReturning(jsonResponse(unchangedReply('a')));
    await fix('a', 'k', fetchMock);

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://api.anthropic.com/v1/messages',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('reads the tool call after thinking blocks', async () => {
    const body = {
      stop_reason: 'tool_use',
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        ...unchangedReply('Ich bin müde.').content,
      ],
    };
    const result = await fix('Ich bin müde.', 'k', fetchReturning(jsonResponse(body)));

    expect(result).toStrictEqual({ fixed: 'Ich bin müde.', segments: [] });
  });

  it('ignores malformed and unrelated blocks', async () => {
    const body = { content: ['junk', { type: 'tool_use', name: 'other', input: {} }] };

    await expect(fix('a', 'k', fetchReturning(jsonResponse(body)))).rejects.toThrow(
      /Unexpected response/u,
    );
  });
});

describe('language', () => {
  it('asks only for segments', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Promise.resolve(jsonResponse(unchangedReply('a'))),
    );
    await fix('a', 'k', fetchMock);
    const schema = sentRequest(fetchMock).body.tools[0]?.input_schema;

    expect(Object.keys(schema?.properties ?? {})).toStrictEqual(['segments']);
    expect(schema?.required).toStrictEqual(['segments']);
  });

  it('ignores a language the model reports anyway', async () => {
    const segments = [{ text: 'Ich bin müde.' }];
    const result = await fix(
      'Ich bin müde.',
      'k',
      fetchReturning(jsonResponse(toolUse({ language: 'German', segments }))),
    );

    expect(result).toStrictEqual({ fixed: 'Ich bin müde.', segments: [] });
  });
});

describe(buildSystemPrompt, () => {
  it('names the text language and the reason language', () => {
    const prompt = buildSystemPrompt({
      language: 'German',
      reasonLanguage: 'English',
      provider: 'anthropic',
    });

    expect(prompt).toContain('Help me fix my German.');
    expect(prompt).toContain('"reason": in English');
    expect(prompt).not.toMatch(/detect/iu);
  });

  it('names a same-language reason', () => {
    const prompt = buildSystemPrompt({
      language: 'Spanish',
      reasonLanguage: 'same',
      provider: 'anthropic',
    });

    expect(prompt).toContain('Help me fix my Spanish.');
    expect(prompt).toContain('"reason": in the same language as the text');
  });

  it('sends the settings in the request', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Promise.resolve(jsonResponse(toolUse({ segments: [{ text: 'a' }] }))),
    );
    await fixText(
      'a',
      'k',
      { language: 'French', reasonLanguage: 'German', provider: 'anthropic' },
      fetchMock,
    );
    const { body } = sentRequest(fetchMock);

    expect(systemText(body.system)).toContain('French text');
    expect(systemText(body.system)).toContain('"reason": in German');
  });
});
