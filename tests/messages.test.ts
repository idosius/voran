import { describe, expect, it } from 'vitest';
import { buildTools, jsonSchemaOf } from '../src/correction';
import {
  backgroundRequestSchema,
  fixResponseSchema,
  fixResultSchema,
  segmentListSchema,
  startMessageSchema,
} from '../src/messages';
import * as z from '../src/zod';

describe('start message schema', () => {
  it('validates shape', () => {
    expect(startMessageSchema.safeParse({ type: 'voran:start', selectionText: 'a' }).success).toBe(
      true,
    );
    expect(startMessageSchema.safeParse({ type: 'voran:start' }).success).toBe(false);
    expect(startMessageSchema.safeParse({ type: 'other', selectionText: 'a' }).success).toBe(false);
    expect(startMessageSchema.safeParse(undefined).success).toBe(false);
  });
});

describe('background request schema', () => {
  it('validates shape', () => {
    expect(backgroundRequestSchema.safeParse({ type: 'voran:fix', text: 'a' }).success).toBe(true);
    expect(backgroundRequestSchema.safeParse({ type: 'voran:open-options' }).success).toBe(true);
    expect(backgroundRequestSchema.safeParse({ type: 'voran:fix' }).success).toBe(false);
    expect(backgroundRequestSchema.safeParse({ type: 'nope' }).success).toBe(false);
    expect(backgroundRequestSchema.safeParse(1).success).toBe(false);
  });
});

describe('segment list schema', () => {
  it('validates shape', () => {
    const change = { original: 'a', fixed: 'b', reason: 'r' };

    expect(segmentListSchema.safeParse([{ text: 'x' }, change]).success).toBe(true);
    expect(segmentListSchema.safeParse([]).success).toBe(true);
    expect(segmentListSchema.safeParse([{ original: 'a', fixed: 'b' }]).success).toBe(false);
    expect(segmentListSchema.safeParse(['x']).success).toBe(false);
    expect(segmentListSchema.safeParse({ text: 'x' }).success).toBe(false);
  });

  it('rejects objects that mix both segment shapes', () => {
    expect(segmentListSchema.safeParse([{ text: 'k', original: 'a' }]).success).toBe(false);
    expect(segmentListSchema.safeParse([{ text: 'k', original: undefined }]).success).toBe(false);
    expect(
      segmentListSchema.safeParse([{ text: 'k', original: 'a', fixed: 'b', reason: 'r' }]).data,
    ).toStrictEqual([{ original: 'a', fixed: 'b', reason: 'r' }]);
  });
});

describe('fix result schema', () => {
  it('validates shape', () => {
    expect(fixResultSchema.safeParse({ fixed: 'a', segments: [] }).success).toBe(true);
    expect(fixResultSchema.safeParse({ fixed: 'a' }).success).toBe(false);
    expect(fixResultSchema.safeParse({ fixed: 1, segments: [] }).success).toBe(false);
  });
});

describe('fix response schema', () => {
  it('validates shape', () => {
    const result = { fixed: 'a', segments: [] };

    expect(fixResponseSchema.safeParse({ ok: true, result }).success).toBe(true);

    const failure = { ok: false, error: 'x', needsOptions: true };

    expect(fixResponseSchema.safeParse(failure).success).toBe(true);
    expect(fixResponseSchema.safeParse({ ok: false, error: 'x' }).success).toBe(false);
    expect(fixResponseSchema.safeParse({ ok: true }).success).toBe(false);
    expect(fixResponseSchema.safeParse(undefined).success).toBe(false);
  });
});

describe('tool JSON schemas', () => {
  it('describes the submit_correction arguments exactly as sent to the model', () => {
    expect(buildTools()[0]?.schema).toStrictEqual({
      type: 'object',
      properties: {
        segments: {
          type: 'array',
          items: {
            anyOf: [
              {
                type: 'object',
                properties: { text: { type: 'string' } },
                required: ['text'],
              },
              {
                type: 'object',
                properties: {
                  original: { type: 'string' },
                  fixed: { type: 'string' },
                  reason: { type: 'string' },
                },
                required: ['original', 'fixed', 'reason'],
              },
            ],
          },
        },
      },
      required: ['segments'],
    });
  });

  it('drops the $schema key', () => {
    expect(jsonSchemaOf(z.object({}))).toStrictEqual({ type: 'object', properties: {} });
  });
});
