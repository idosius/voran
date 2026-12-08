import { MODELS } from './constants';
import type { CorrectionRequest, ProviderAdapter, Reply, ToolCall } from './correction';
import * as z from './zod';

const EFFORT = 'low';

function anthropicBody(request: CorrectionRequest): unknown {
  return {
    model: request.model,
    max_tokens: request.maxTokens,
    output_config: { effort: EFFORT },
    system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
    tools: request.tools.map((tool) => {
      return {
        name: tool.name,
        description: tool.description,
        input_schema: tool.schema,
      };
    }),
    tool_choice: { type: request.forceTool ? 'any' : 'auto', disable_parallel_tool_use: true },
    messages: [{ role: 'user', content: request.text }],
  };
}

const bodySchema = z.object({
  stop_reason: z.optional(z.unknown()),
  content: z.optional(z.unknown()),
});

const contentSchema = z.array(z.unknown());

const toolUseSchema = z.object({
  type: z.literal('tool_use'),
  name: z.string(),
  input: z.optional(z.unknown()),
});

function readAnthropic(raw: unknown): Reply {
  const body = bodySchema.safeParse(raw);
  if (!body.success) {
    return { kind: 'invalid' };
  }
  const { stop_reason: stopReason } = body.data;
  if (stopReason === 'max_tokens') {
    return { kind: 'truncated' };
  }
  const content = contentSchema.safeParse(body.data.content);
  if (!content.success) {
    return { kind: 'invalid' };
  }
  const calls: ToolCall[] = [];
  for (const block of content.data) {
    const call = toolUseSchema.safeParse(block);
    if (call.success) {
      calls.push({ name: call.data.name, input: call.data.input });
    }
  }
  if (calls.length > 0) {
    return { kind: 'tool', calls };
  }
  return stopReason === 'end_turn' ? { kind: 'plain' } : { kind: 'invalid' };
}

export const anthropicAdapter: ProviderAdapter = {
  url: 'https://api.anthropic.com/v1/messages',
  model: MODELS.anthropic,
  keyCheckUrl: `https://api.anthropic.com/v1/models/${MODELS.anthropic}`,
  keyCheckCoversModel: true,
  headers: (apiKey) => {
    return {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  },
  body: anthropicBody,
  read: readAnthropic,
};
