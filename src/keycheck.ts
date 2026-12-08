import { anthropicAdapter } from './claude';
import { type ProviderAdapter, isOutOfQuota } from './correction';
import { openaiAdapter } from './openai';
import { openrouterAdapter } from './openrouter';
import { PROVIDER_INFO, type ProviderId, keyOwner } from './providers';

export interface KeyCheck {
  readonly ok: boolean;
  readonly message: string;
}

const ADAPTERS: Readonly<Record<ProviderId, ProviderAdapter>> = {
  anthropic: anthropicAdapter,
  openai: openaiAdapter,
  openrouter: openrouterAdapter,
};

const CHECK_TIMEOUT_MS = 15_000;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;
const KEY_CHARACTERS = /^[\u{21}-\u{7E}]+$/u;

function failure(message: string): KeyCheck {
  return { ok: false, message };
}

function messageForStatus(status: number, provider: ProviderId, adapter: ProviderAdapter): string {
  const { company } = PROVIDER_INFO[provider];
  switch (status) {
    case HTTP_UNAUTHORIZED: {
      return `${company} did not accept this key. Check that you copied all of it.`;
    }
    case HTTP_FORBIDDEN:
    case HTTP_NOT_FOUND: {
      return adapter.keyCheckCoversModel
        ? `This key cannot use ${adapter.model}. Check your ${company} account.`
        : `${company} did not accept this key. Check that it is enabled in your ${company} account.`;
    }
    case HTTP_TOO_MANY_REQUESTS: {
      return `${company} is busy right now. Try again in a moment.`;
    }
    default: {
      return status >= HTTP_SERVER_ERROR
        ? `${company} is not responding right now. Try again later.`
        : `${company} answered with an unexpected error (HTTP ${String(status)}).`;
    }
  }
}

export async function checkApiKey(
  provider: ProviderId,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<KeyCheck> {
  const key = apiKey.trim();
  const { company } = PROVIDER_INFO[provider];
  if (key === '') {
    return failure(`Paste your ${company} API key first.`);
  }
  const owner = keyOwner(provider, key);
  if (owner !== undefined) {
    return failure(
      `This is an ${owner.company} key. Choose ${owner.company} as the AI service, or paste an ${company} key.`,
    );
  }
  if (!KEY_CHARACTERS.test(key)) {
    return failure(
      'This key contains spaces or characters that do not belong in it. Copy it again from your account.',
    );
  }
  const adapter = ADAPTERS[provider];
  let response: Response;
  try {
    response = await fetchImpl(adapter.keyCheckUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      headers: adapter.headers(key),
    });
  } catch (error) {
    return failure(
      error instanceof DOMException && error.name === 'TimeoutError'
        ? `${company} took too long to answer. Try again.`
        : `Could not reach ${company}. Check your internet connection.`,
    );
  }
  if (response.ok) {
    return { ok: true, message: `Your ${company} key works.` };
  }
  return failure(
    (await isOutOfQuota(response))
      ? `This key works, but your ${company} account has no credit left. Check your billing.`
      : messageForStatus(response.status, provider, adapter),
  );
}
