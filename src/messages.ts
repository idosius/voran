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

const unchangedSegmentSchema = z.object({ text: z.string() });

const changedSegmentSchema = z.object({
  original: z.string(),
  fixed: z.string(),
  reason: z.string(),
});

/**
Validates one segment. A value with an `original` key must be a complete correction: it is never
read as an unchanged piece. Unknown keys are dropped.
*/
export const segmentSchema: z.ZodType<Segment> = z.union([
  changedSegmentSchema,
  unchangedSegmentSchema.extend({ original: z.never().optional() }),
]);

export const segmentListSchema: z.ZodType<Segment[]> = z.array(segmentSchema);

export const fixResultSchema: z.ZodType<FixResult> = z.object({
  fixed: z.string(),
  segments: segmentListSchema,
});

/**
Arguments of the `submit_correction` tool.
*/
export const segmentsInputSchema: z.ZodType<{ segments: Segment[] }> = z.object({
  segments: segmentListSchema,
});

/**
JSON Schema of the `submit_correction` arguments, as the model sees it. Built from the plain segment
shapes, unchanged pieces first, without the parse-only guard against mixed shapes.
*/
const plainSegmentSchema = z.union([unchangedSegmentSchema, changedSegmentSchema]);

export const segmentsInputJsonSchema: Record<string, unknown> = jsonSchemaOf(
  z.object({ segments: z.array(plainSegmentSchema) }),
);

/**
JSON Schema for tool arguments: the input shape, without the `$schema` key, which the APIs do not need.
*/
export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: 'input' });
  return Object.fromEntries(Object.entries(json).filter(([key]) => key !== '$schema'));
}

export const startMessageSchema: z.ZodType<StartMessage> = z.object({
  type: z.literal('voran:start'),
  selectionText: z.string(),
});

export const backgroundRequestSchema: z.ZodType<BackgroundRequest> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('voran:fix'), text: z.string() }),
  z.object({ type: z.literal('voran:open-options') }),
]);

export function isChangedSegment(value: Segment): value is ChangedSegment {
  return 'original' in value;
}
