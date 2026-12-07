import { describe, expect, it, vi } from 'vitest';
import { CACHE_STORAGE_KEY, createFixCache } from '../src/cache';
import type { Settings } from '../src/languages';
import type { FixResult } from '../src/messages';
import { SETTINGS, memoryStorage } from './helpers';

const corrected: FixResult = {
  fixed: 'Die Kinder spielen.',
  segments: [
    { text: 'Die Kinder ' },
    { original: 'spielt', fixed: 'spielen', reason: 'verb agreement' },
    { text: '.' },
  ],
};

describe(createFixCache, () => {
  it('computes once and serves the same text from the cache', async () => {
    const cache = createFixCache(memoryStorage());
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(corrected));

    await expect(cache.run('Die Kinder spielt.', SETTINGS, compute)).resolves.toStrictEqual(
      corrected,
    );
    await expect(cache.run('Die Kinder spielt.', SETTINGS, compute)).resolves.toStrictEqual(
      corrected,
    );
    expect(compute).toHaveBeenCalledExactlyOnceWith();
  });

  it('treats the applied correction as already correct', async () => {
    const cache = createFixCache(memoryStorage());
    await cache.run('Die Kinder spielt.', SETTINGS, async () => Promise.resolve(corrected));
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(corrected));

    await expect(cache.run('Die Kinder spielen.', SETTINGS, compute)).resolves.toStrictEqual({
      fixed: 'Die Kinder spielen.',
      segments: [],
    });
    expect(compute).not.toHaveBeenCalled();
  });

  it('stores an already correct text once', async () => {
    const store = memoryStorage();
    const cache = createFixCache(store);
    const correct: FixResult = { fixed: 'Gut.', segments: [] };
    await cache.run('Gut.', SETTINGS, async () => Promise.resolve(correct));

    expect(store.data[CACHE_STORAGE_KEY]).toHaveLength(1);

    const changed: FixResult = { fixed: 'Gut!', segments: [] };
    await cache.run('Gut', SETTINGS, async () => Promise.resolve(changed));
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(changed));

    await expect(cache.run('Gut!', SETTINGS, compute)).resolves.toStrictEqual(changed);
    expect(compute).not.toHaveBeenCalled();
  });

  it('keys results by settings', async () => {
    const cache = createFixCache(memoryStorage());
    const other: Settings = { language: 'German', reasonLanguage: 'German', provider: 'anthropic' };
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(corrected));
    await cache.run('Die Kinder spielt.', SETTINGS, compute);
    await cache.run('Die Kinder spielt.', other, compute);

    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('keys results by provider', async () => {
    const cache = createFixCache(memoryStorage());
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(corrected));
    await cache.run('Die Kinder spielt.', SETTINGS, compute);
    await cache.run('Die Kinder spielt.', { ...SETTINGS, provider: 'openai' }, compute);

    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('shares one computation between concurrent requests', async () => {
    const cache = createFixCache(memoryStorage());
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(corrected));
    const results = await Promise.all([
      cache.run('Die Kinder spielt.', SETTINGS, compute),
      cache.run('Die Kinder spielt.', SETTINGS, compute),
    ]);

    expect(results).toStrictEqual([corrected, corrected]);
    expect(compute).toHaveBeenCalledExactlyOnceWith();
  });

  it('does not cache failures', async () => {
    const cache = createFixCache(memoryStorage());

    await expect(
      cache.run('a', SETTINGS, async () => Promise.reject(new Error('offline'))),
    ).rejects.toThrow('offline');

    const compute = vi.fn<() => Promise<FixResult>>(async () =>
      Promise.resolve({ fixed: 'a', segments: [] }),
    );
    await cache.run('a', SETTINGS, compute);

    expect(compute).toHaveBeenCalledExactlyOnceWith();
  });

  it('evicts the least recently used entry beyond the limit', async () => {
    const cache = createFixCache(memoryStorage(), 2);
    const compute = vi.fn<(text: string) => Promise<FixResult>>(async (text: string) =>
      Promise.resolve({ fixed: text, segments: [] }),
    );
    async function run(text: string): Promise<FixResult> {
      return cache.run(text, SETTINGS, async () => compute(text));
    }
    await run('a');
    await run('b');
    // Using 'a' again makes it the most recent.
    await run('a');
    // Adding 'c' evicts 'b'.
    await run('c');
    await run('a');

    expect(compute).toHaveBeenCalledTimes(3);

    await run('b');

    expect(compute).toHaveBeenCalledTimes(4);
  });

  it('ignores malformed stored data', async () => {
    const store = memoryStorage();
    store.data[CACHE_STORAGE_KEY] = [
      'junk',
      { key: 'k', result: { fixed: 1 } },
      { key: 'k', result: { fixed: 'x', segments: [{ bogus: 1 }] } },
    ];
    const compute = vi.fn<() => Promise<FixResult>>(async () => Promise.resolve(corrected));
    await createFixCache(store).run('Die Kinder spielt.', SETTINGS, compute);

    expect(compute).toHaveBeenCalledExactlyOnceWith();

    store.data[CACHE_STORAGE_KEY] = 'junk';
    await createFixCache(store).run('x', SETTINGS, compute);

    expect(compute).toHaveBeenCalledTimes(2);
  });
});
