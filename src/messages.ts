import * as z from './zod';

type Text = z.ZodMiniString<string>;

/**
Unchanged piece of the checked text. Plain shape: also the source of the tool JSON Schema.
*/
export const unchangedSegmentSchema: z.ZodMiniObject<{ text: Text }> = z.object({
  text: z.string(),
});

/**
A correction: `original` is the wrong span in the input, `fixed` its replacement (empty to delete,
empty `original` to insert). Plain shape: also the source of the tool JSON Schema.
*/
export const changedSegmentSchema: z.ZodMiniObject<{ original: Text; fixed: Text; reason: Text }> =
  z.object({
    original: z.string(),
    fixed: z.string(),
    reason: z.string(),
  });

export type UnchangedSegment = z.infer<typeof unchangedSegmentSchema>;

export type ChangedSegment = z.infer<typeof changedSegmentSchema>;

/**
Part of the checked text, in order. Joining `text`/`original` gives the input; `text`/`fixed` the correction.
*/
export type Segment = UnchangedSegment | ChangedSegment;

// An unchanged piece that has no `original` key at all, not even `original: undefined`.
const onlyUnchangedSegmentSchema: z.ZodMiniObject<{
  text: Text;
  original: z.ZodMiniExactOptional<z.ZodMiniNever>;
}> = z.extend(unchangedSegmentSchema, { original: z.exactOptional(z.never()) });

/**
Validates one segment. A value with an `original` key must be a complete correction: it is never
read as an unchanged piece. Unknown keys are dropped.
*/
export const segmentSchema: z.ZodMiniUnion<
  [typeof changedSegmentSchema, typeof onlyUnchangedSegmentSchema]
> = z.union([changedSegmentSchema, onlyUnchangedSegmentSchema]);

export const segmentListSchema: z.ZodMiniArray<typeof segmentSchema> = z.array(segmentSchema);

/**
A correction result. `segments` is empty when no per-change reasons are available.
*/
export const fixResultSchema: z.ZodMiniObject<{
  fixed: Text;
  segments: typeof segmentListSchema;
}> = z.object({
  fixed: z.string(),
  segments: segmentListSchema,
});

export type FixResult = z.infer<typeof fixResultSchema>;

/**
Arguments of the `submit_correction` tool.
*/
export const segmentsInputSchema: z.ZodMiniObject<{ segments: typeof segmentListSchema }> =
  z.object({ segments: segmentListSchema });

export const startMessageSchema: z.ZodMiniObject<{
  type: z.ZodMiniLiteral<'voran:start'>;
  selectionText: Text;
}> = z.object({
  type: z.literal('voran:start'),
  selectionText: z.string(),
});

export type StartMessage = z.infer<typeof startMessageSchema>;

const fixRequestSchema: z.ZodMiniObject<{ type: z.ZodMiniLiteral<'voran:fix'>; text: Text }> =
  z.object({ type: z.literal('voran:fix'), text: z.string() });

const openOptionsRequestSchema: z.ZodMiniObject<{ type: z.ZodMiniLiteral<'voran:open-options'> }> =
  z.object({ type: z.literal('voran:open-options') });

export const backgroundRequestSchema: z.ZodMiniDiscriminatedUnion<
  [typeof fixRequestSchema, typeof openOptionsRequestSchema],
  'type'
> = z.discriminatedUnion('type', [fixRequestSchema, openOptionsRequestSchema]);

export type BackgroundRequest = z.infer<typeof backgroundRequestSchema>;

const fixSuccessSchema: z.ZodMiniObject<{
  ok: z.ZodMiniLiteral<true>;
  result: typeof fixResultSchema;
}> = z.object({ ok: z.literal(true), result: fixResultSchema });

const fixFailureSchema: z.ZodMiniObject<{
  ok: z.ZodMiniLiteral<false>;
  error: Text;
  needsOptions: z.ZodMiniBoolean<boolean>;
}> = z.object({ ok: z.literal(false), error: z.string(), needsOptions: z.boolean() });

export const fixResponseSchema: z.ZodMiniDiscriminatedUnion<
  [typeof fixSuccessSchema, typeof fixFailureSchema],
  'ok'
> = z.discriminatedUnion('ok', [fixSuccessSchema, fixFailureSchema]);

export type FixResponse = z.infer<typeof fixResponseSchema>;

export function isChangedSegment(value: Segment): value is ChangedSegment {
  return 'original' in value;
}
