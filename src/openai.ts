import { MODELS } from './constants';
import type { CorrectionRequest, ProviderAdapter, Reply, ToolCall } from './correction';
import * as z from './zod';

const EFFORT = 'low';

function openaiBody(request: CorrectionRequest): unknown {
  return {
    model: request.model,
    instructions: request.system,
    input: request.text,
    max_output_tokens: request.maxTokens,
    reasoning: { effort: EFFORT },
    tools: request.tools.map((tool) => {
      return {
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: tool.schema,
        strict: false,
      };
    }),
    tool_choice: request.forceTool ? 'required' : 'auto',
    parallel_tool_calls: false,
    store: false,
  };
}

const bodySchema = z.object({ status: z.optional(z.unknown()), output: z.optional(z.unknown()) });

const truncatedSchema = z.object({
  status: z.literal('incomplete'),
  incomplete_details: z.object({ reason: z.literal('max_output_tokens') }),
});

const outputSchema = z.array(z.unknown());

const functionCallSchema = z.object({
  type: z.literal('function_call'),
  name: z.string(),
  arguments: z.optional(z.unknown()),
});

const refusalPartSchema = z.object({ type: z.literal('refusal') });

const refusalSchema = z.object({
  type: z.literal('message'),
  content: z
    .array(z.unknown())
    .check(z.refine((parts) => parts.some((part) => refusalPartSchema.safeParse(part).success))),
});

export function parseArguments(value: unknown): unknown {
  const text = z.string().safeParse(value);
  if (!text.success) {
    return undefined;
  }
  try {
    return JSON.parse(text.data) as unknown;
  } catch {
    return undefined;
  }
}

function readOpenai(raw: unknown): Reply {
  const body = bodySchema.safeParse(raw);
  if (!body.success) {
    return { kind: 'invalid' };
  }
  if (truncatedSchema.safeParse(raw).success) {
    return { kind: 'truncated' };
  }
  const output = outputSchema.safeParse(body.data.output);
  if (!output.success) {
    return { kind: 'invalid' };
  }
  const calls: ToolCall[] = [];
  let refused = false;
  for (const item of output.data) {
    const call = functionCallSchema.safeParse(item);
    if (call.success) {
      const input = parseArguments(call.data.arguments);
      if (input === undefined) {
        return { kind: 'malformed' };
      }
      calls.push({ name: call.data.name, input });
    }
    refused ||= refusalSchema.safeParse(item).success;
  }
  if (calls.length > 0) {
    return { kind: 'tool', calls };
  }
  return !refused && body.data.status === 'completed' ? { kind: 'plain' } : { kind: 'invalid' };
}

export const openaiAdapter: ProviderAdapter = {
  url: 'https://api.openai.com/v1/responses',
  model: MODELS.openai,
  keyCheckUrl: `https://api.openai.com/v1/models/${MODELS.openai}`,
  keyCheckCoversModel: true,
  headers: (apiKey) => {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    };
  },
  body: openaiBody,
  read: readOpenai,
};
