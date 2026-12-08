import { MODELS } from './constants';
import type { CorrectionRequest, ProviderAdapter, Reply, ToolCall } from './correction';
import { parseArguments } from './openai';
import * as z from './zod';

const EFFORT = 'low';

function openrouterBody(request: CorrectionRequest): unknown {
  return {
    model: request.model,
    messages: [
      {
        role: 'system',
        content: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
      },
      { role: 'user', content: request.text },
    ],
    max_tokens: request.maxTokens,
    reasoning: request.forceTool ? { enabled: false } : { effort: EFFORT },
    tools: request.tools.map((tool) => {
      return {
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.schema },
      };
    }),
    tool_choice: request.forceTool ? 'required' : 'auto',
    parallel_tool_calls: false,
    provider: {
      data_collection: 'deny',
      require_parameters: true,
    },
  };
}

const bodySchema = z.object({ error: z.optional(z.unknown()), choices: z.optional(z.unknown()) });

const messageSchema = z.object({
  refusal: z.optional(z.unknown()),
  tool_calls: z.optional(z.unknown()),
});

const choiceSchema = z.object({
  error: z.optional(z.unknown()),
  finish_reason: z.optional(z.unknown()),
  message: messageSchema,
});

const choicesSchema = z.tuple([choiceSchema]);

const toolCallsSchema = z.catch(z.array(z.unknown()), []);

const functionSchema = z.object({ name: z.string(), arguments: z.optional(z.unknown()) });

const toolCallSchema = z.object({ type: z.literal('function'), function: functionSchema });

const refusalSchema = z.string();

function readCalls(toolCalls: unknown): ToolCall[] | undefined {
  const calls: ToolCall[] = [];
  for (const item of toolCallsSchema.parse(toolCalls)) {
    const call = toolCallSchema.safeParse(item);
    if (!call.success) {
      continue;
    }
    const input = parseArguments(call.data.function.arguments);
    if (input === undefined) {
      return undefined;
    }
    calls.push({ name: call.data.function.name, input });
  }
  return calls;
}

function readOpenrouter(raw: unknown): Reply {
  const body = bodySchema.safeParse(raw);
  if (!body.success || body.data.error !== undefined) {
    return { kind: 'invalid' };
  }
  const choices = choicesSchema.safeParse(body.data.choices);
  if (!choices.success) {
    return { kind: 'invalid' };
  }
  const [choice] = choices.data;
  if (choice.error !== undefined) {
    return { kind: 'invalid' };
  }
  if (choice.finish_reason === 'length') {
    return { kind: 'truncated' };
  }
  const calls = readCalls(choice.message.tool_calls);
  if (calls === undefined) {
    return { kind: 'malformed' };
  }
  if (calls.length > 0) {
    return { kind: 'tool', calls };
  }
  const refused = refusalSchema.safeParse(choice.message.refusal).success;
  return !refused && choice.finish_reason === 'stop' ? { kind: 'plain' } : { kind: 'invalid' };
}

const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;

const moderationMetadataSchema = z.object({ reasons: z.array(z.unknown()) });

const moderationSchema = z.object({ error: z.object({ metadata: moderationMetadataSchema }) });

function openrouterError(status: number, body: unknown): string | undefined {
  if (status === HTTP_FORBIDDEN && moderationSchema.safeParse(body).success) {
    return 'OpenRouter moderation blocked this text.';
  }
  if (status === HTTP_NOT_FOUND) {
    return `OpenRouter found no provider for ${MODELS.openrouter} that matches Voran's privacy rule (no data collection) and your OpenRouter privacy settings.`;
  }
  return undefined;
}

export const openrouterAdapter: ProviderAdapter = {
  url: 'https://openrouter.ai/api/v1/chat/completions',
  model: MODELS.openrouter,
  keyCheckUrl: 'https://openrouter.ai/api/v1/key',
  keyCheckCoversModel: false,
  errorMessage: openrouterError,
  headers: (apiKey) => {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      'x-openrouter-title': 'Voran',
    };
  },
  body: openrouterBody,
  read: readOpenrouter,
};
