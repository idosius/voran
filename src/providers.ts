import * as z from './zod';

export const providerIdSchema: z.ZodMiniEnum<{
  anthropic: 'anthropic';
  openai: 'openai';
  openrouter: 'openrouter';
}> = z.enum(['anthropic', 'openai', 'openrouter']);

export type ProviderId = z.infer<typeof providerIdSchema>;

export interface ProviderInfo {
  readonly id: ProviderId;
  readonly company: string;
  readonly product: string;
  readonly host: string;
  readonly origin: string;
  readonly keyUrl: string;
  readonly keyPattern: RegExp;
}

export const PROVIDER_INFO: Readonly<Record<ProviderId, ProviderInfo>> = {
  anthropic: {
    id: 'anthropic',
    company: 'Anthropic',
    product: 'Claude',
    host: 'api.anthropic.com',
    origin: 'https://api.anthropic.com/*',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPattern: /^sk-ant-/u,
  },
  openai: {
    id: 'openai',
    company: 'OpenAI',
    product: 'OpenAI',
    host: 'api.openai.com',
    origin: 'https://api.openai.com/*',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPattern: /^sk-(?!ant-|or-)/u,
  },
  openrouter: {
    id: 'openrouter',
    company: 'OpenRouter',
    product: 'OpenRouter',
    host: 'openrouter.ai',
    origin: 'https://openrouter.ai/api/*',
    keyUrl: 'https://openrouter.ai/settings/keys',
    keyPattern: /^sk-or-/u,
  },
};

export const PROVIDERS: readonly ProviderInfo[] = Object.values(PROVIDER_INFO);

export const DEFAULT_PROVIDER: ProviderId = 'anthropic';

export const apiKeySchema: z.ZodMiniString<string> = z.string().check(z.minLength(1));

export function keyOwner(provider: ProviderId, apiKey: string): ProviderInfo | undefined {
  return PROVIDERS.find((other) => other.id !== provider && other.keyPattern.test(apiKey));
}
