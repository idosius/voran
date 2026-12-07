import { describe, expect, it } from 'vitest';
import { type DiffSegment, alignTokens, inlineDiff } from '../src/diff';

function exact(fromToken: string, toToken: string): boolean {
  return fromToken === toToken;
}

function blank(fromToken: string, toToken: string): boolean {
  return fromToken.trim() === toToken.trim();
}

function rebuild(segments: readonly DiffSegment[], skip: 'add' | 'remove'): string {
  return segments
    .filter((segment) => segment.kind !== skip)
    .map((segment) => segment.text)
    .join('');
}

describe(inlineDiff, () => {
  it('returns no segments for identical text', () => {
    expect(inlineDiff('Hallo Welt', 'Hallo Welt')).toStrictEqual([]);
  });

  it('marks only the changed word, leaving punctuation as equal text', () => {
    expect(inlineDiff('Die Kinder spielt.', 'Die Kinder spielen.')).toStrictEqual([
      { kind: 'equal', text: 'Die Kinder ' },
      { kind: 'remove', text: 'spielt' },
      { kind: 'add', text: 'spielen' },
      { kind: 'equal', text: '.' },
    ]);
  });

  it('keeps line breaks inside equal segments', () => {
    expect(inlineDiff('eins\nzwei\ndrei', 'eins\nzwie\ndrei')).toStrictEqual([
      { kind: 'equal', text: 'eins\n' },
      { kind: 'remove', text: 'zwei' },
      { kind: 'add', text: 'zwie' },
      { kind: 'equal', text: '\ndrei' },
    ]);
  });

  it('shows whitespace-only changes', () => {
    expect(inlineDiff('a  b', 'a b').some((segment) => segment.kind !== 'equal')).toBe(true);
  });

  it.each([
    ['Das ist Müll.', 'Das ist Mull.', 'Müll', 'Mull'],
    ['Die Straße ist lang.', 'Die Strasse ist lang.', 'Straße', 'Strasse'],
    ['Es ist schön.', 'Es ist schon.', 'schön', 'schon'],
  ])('replaces whole German words, not fragments: %j', (original, fixed, removed, added) => {
    const segments = inlineDiff(original, fixed).filter((segment) => segment.kind !== 'equal');

    expect(segments).toStrictEqual([
      { kind: 'remove', text: removed },
      { kind: 'add', text: added },
    ]);
  });

  it.each([
    ['Ich habe gestern ein Buch gelesen.', 'Ich habe gestern ein Buch gelesen, das war gut.'],
    ['Die Kinder spielt im Garten.', 'Die Kinder spielen im Garten.'],
    ['-- Hallo', '++ Hallo!'],
    ['a\n', 'b\n'],
  ])('reconstructs both texts from the segments: %j', (original, fixed) => {
    const segments = inlineDiff(original, fixed);

    expect(rebuild(segments, 'add')).toBe(original);
    expect(rebuild(segments, 'remove')).toBe(fixed);
  });
});

describe('inlineDiff with accented letters', () => {
  it.each([
    ['Ça coûte trop cher', 'Ça coûtait trop cher', 'coûte', 'coûtait'],
    ['Tôi thích ăn táo', 'Tôi thích ăn tảo', 'táo', 'tảo'],
  ])('replaces whole words, not letters: %j', (original, fixed, removed, added) => {
    const changes = inlineDiff(original, fixed).filter((part) => part.kind !== 'equal');

    expect(changes).toStrictEqual([
      { kind: 'remove', text: removed },
      { kind: 'add', text: added },
    ]);
  });
});

describe(alignTokens, () => {
  it('pairs the shared words of both texts with their character ranges', () => {
    expect(alignTokens('a b', 'x a b', exact)).toStrictEqual([
      { fromStart: 0, fromEnd: 1, toStart: 2, toEnd: 3 },
      { fromStart: 1, fromEnd: 2, toStart: 3, toEnd: 4 },
      { fromStart: 2, fromEnd: 3, toStart: 4, toEnd: 5 },
    ]);
  });

  it('skips words only one text has and lets the comparator decide equality', () => {
    expect(alignTokens('a  b c', 'a b', blank)).toStrictEqual([
      { fromStart: 0, fromEnd: 1, toStart: 0, toEnd: 1 },
      { fromStart: 1, fromEnd: 3, toStart: 1, toEnd: 2 },
      { fromStart: 3, fromEnd: 4, toStart: 2, toEnd: 3 },
    ]);
  });

  it('finds nothing to pair in unrelated texts', () => {
    expect(alignTokens('abc', 'xyz', exact)).toStrictEqual([]);
  });
});
