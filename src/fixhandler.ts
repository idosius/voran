import type { FixCache } from './cache';
import {
  STORAGE_KEYS_API_KEY,
  STORAGE_KEY_LANGUAGE,
  STORAGE_KEY_PROVIDER,
  STORAGE_KEY_REASON_LANGUAGE,
} from './constants';
import { CorrectionError, fixText, hasLetters } from './correction';
import { normalizeSettings } from './languages';
import type { FixResponse, StartMessage } from './messages';
import { NoAccessError, type PermissionsApi, requireApiAccess } from './permissions';
import { PROVIDER_INFO, apiKeySchema } from './providers';

export interface FixHandlerDeps {
  readonly storage: { get: (keys: string[]) => Promise<Record<string, unknown>> };
  readonly permissions: PermissionsApi;
  readonly cache: FixCache;
  readonly fix?: typeof fixText;
}

export function createFixHandler(deps: FixHandlerDeps): (text: string) => Promise<FixResponse> {
  const { storage, permissions, cache, fix = fixText } = deps;
  return async (text) => {
    const stored = await storage.get([
      ...Object.values(STORAGE_KEYS_API_KEY),
      STORAGE_KEY_LANGUAGE,
      STORAGE_KEY_REASON_LANGUAGE,
      STORAGE_KEY_PROVIDER,
    ]);
    const settings = normalizeSettings(stored);
    const key = apiKeySchema.safeParse(stored[STORAGE_KEYS_API_KEY[settings.provider]]);
    if (!key.success) {
      return {
        ok: false,
        error: `No ${PROVIDER_INFO[settings.provider].company} API key set.`,
        needsOptions: true,
      };
    }
    const { language } = settings;
    if (language === undefined) {
      return { ok: false, error: 'No text language set.', needsOptions: true };
    }
    const apiKey = key.data;
    const chosen = { ...settings, language };
    try {
      const result = await cache.run(text, chosen, async () => {
        if (hasLetters(text)) {
          await requireApiAccess(permissions, settings.provider);
        }
        return fix(text, apiKey, chosen);
      });
      return { ok: true, result };
    } catch (error) {
      if (error instanceof NoAccessError) {
        return { ok: false, error: error.message, needsOptions: true };
      }
      const message = error instanceof CorrectionError ? error.message : 'Unexpected error.';
      return { ok: false, error: message, needsOptions: false };
    }
  };
}

export interface TabsApi {
  readonly sendMessage: (tabId: number, message: StartMessage, frameId: number) => Promise<void>;
  readonly injectContentScript: (tabId: number, frameId: number) => Promise<void>;
}

export async function sendStart(
  tabs: TabsApi,
  tabId: number,
  frameId: number,
  message: StartMessage,
): Promise<void> {
  try {
    await tabs.sendMessage(tabId, message, frameId);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('Receiving end does not exist')) {
      throw error;
    }
    await tabs.injectContentScript(tabId, frameId);
    await tabs.sendMessage(tabId, message, frameId);
  }
}
