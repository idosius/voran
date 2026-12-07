import * as z from './zod';

export interface UnchangedSegment {
  readonly text: string;
}

export interface ChangedSegment {
  readonly original: string;
  readonly fixed: string;
  readonly reason: string;
}

/**
Part of the checked text, in order. Joining `text`/`original` gives the input; `text`/`fixed` the correction.
*/
export type Segment = UnchangedSegment | ChangedSegment;

export interface FixResult {
  readonly fixed: string;
  // Empty when no per-change reasons are available.
  readonly segments: readonly Segment[];
}

export interface StartMessage {
  readonly type: 'voran:start';
  readonly selectionText: string;
}

export type BackgroundRequest =
  { readonly type: 'voran:fix'; readonly text: string } | { readonly type: 'voran:open-options' };

export type FixResponse =
  | { readonly ok: true; readonly result: FixResult }
  | { readonly ok: false; readonly error: string; readonly needsOptions: boolean };

/**
Plain segment shapes, unchanged piece first: also the source of the tool JSON Schema.
*/
export const unchangedSegmentSchema: z.ZodMiniObject<{ text: z.ZodMiniString }> = z.object({
  text: z.string(),
});

export const changedSegmentSchema: z.ZodMiniObject<{
  original: z.ZodMiniString;
  fixed: z.ZodMiniString;
  reason: z.ZodMiniString;
}> = z.object({
  original: z.string(),
  fixed: z.string(),
  reason: z.string(),
});

// An unchanged piece that has no `original` key at all, not even `original: undefined`.
const onlyUnchangedSegmentSchema = z.extend(unchangedSegmentSchema, {
  original: z.exactOptional(z.never()),
});

/**
Validates one segment. A value with an `original` key must be a complete correction: it is never
read as an unchanged piece. Unknown keys are dropped.
*/
export const segmentSchema: z.ZodMiniType<Segment> = z.union([
  changedSegmentSchema,
  onlyUnchangedSegmentSchema,
]);

export const segmentListSchema: z.ZodMiniType<Segment[]> = z.array(segmentSchema);

export const fixResultSchema: z.ZodMiniType<FixResult> = z.object({
  fixed: z.string(),
  segments: segmentListSchema,
});

/**
Arguments of the `submit_correction` tool.
*/
export const segmentsInputSchema: z.ZodMiniType<{ segments: Segment[] }> = z.object({
  segments: segmentListSchema,
});

export const startMessageSchema: z.ZodMiniType<StartMessage> = z.object({
  type: z.literal('voran:start'),
  selectionText: z.string(),
});

export const backgroundRequestSchema: z.ZodMiniType<BackgroundRequest> = z.discriminatedUnion(
  'type',
  [
    z.object({ type: z.literal('voran:fix'), text: z.string() }),
    z.object({ type: z.literal('voran:open-options') }),
  ],
);

export const fixResponseSchema: z.ZodMiniType<FixResponse> = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: fixResultSchema }),
  z.object({ ok: z.literal(false), error: z.string(), needsOptions: z.boolean() }),
]);

export function isChangedSegment(value: Segment): value is ChangedSegment {
  return 'original' in value;
}
