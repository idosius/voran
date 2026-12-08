import { diffArrays } from 'diff';

export type DiffSegmentKind = 'add' | 'remove' | 'equal';

export interface DiffSegment {
  readonly kind: DiffSegmentKind;
  readonly text: string;
}

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'word' });

function tokenize(text: string): string[] {
  return Array.from(SEGMENTER.segment(text), (part) => part.segment);
}

export function inlineDiff(original: string, fixed: string): DiffSegment[] {
  if (original === fixed) {
    return [];
  }
  return diffArrays(tokenize(original), tokenize(fixed)).map((part): DiffSegment => {
    return {
      kind: part.added ? 'add' : part.removed ? 'remove' : 'equal',
      text: part.value.join(''),
    };
  });
}

export interface TokenMatch {
  readonly fromStart: number;
  readonly fromEnd: number;
  readonly toStart: number;
  readonly toEnd: number;
}

export function alignTokens(
  from: string,
  to: string,
  same: (fromToken: string, toToken: string) => boolean,
): TokenMatch[] {
  const fromTokens = tokenize(from);
  const toTokens = tokenize(to);
  const matches: TokenMatch[] = [];
  let fromIndex = 0;
  let toIndex = 0;
  let fromOffset = 0;
  let toOffset = 0;
  const parts = diffArrays(fromTokens, toTokens, { comparator: same });
  for (const part of parts) {
    for (let step = 0; step < part.count; step += 1) {
      const fromLength = part.added ? 0 : (fromTokens[fromIndex]?.length ?? 0);
      const toLength = part.removed ? 0 : (toTokens[toIndex]?.length ?? 0);
      if (!part.added && !part.removed) {
        matches.push({
          fromStart: fromOffset,
          fromEnd: fromOffset + fromLength,
          toStart: toOffset,
          toEnd: toOffset + toLength,
        });
      }
      fromIndex += part.added ? 0 : 1;
      toIndex += part.removed ? 0 : 1;
      fromOffset += fromLength;
      toOffset += toLength;
    }
  }
  return matches;
}
