import type { FixCache } from './cache';
import {
  STORAGE_KEYS_API_KEY,
  STORAGE_KEY_LANGUAGE,
  STORAGE_KEY_PROVIDER,
  STORAGE_KEY_REASON_LANGUAGE,
} from './constants';
import { CorrectionError, fixText, hasLetters } from './correction';
import { normalizeSettings } from './languages';
import { type FixResponse, type StartMessage, backgroundRequestSchema } from './messages';
import { NoAccessError, type PermissionsApi, requireApiAccess } from './permissions';
import { PROVIDER_INFO, apiKeySchema } from './providers';

/**
What the background script needs to answer a `voran:fix` request, so tests can pass fakes.
*/
export interface FixHandlerDeps {
  readonly storage: { get: (keys: string[]) => Promise<Record<string, unknown>> };
  readonly permissions: PermissionsApi;
  readonly cache: FixCache;
  readonly fix?: typeof fixText;
}

/**
Answers `voran:fix` requests: reads the key and settings, checks API access only when the API is
called, and turns every failure into an error response.
*/
export function createFixHandler(deps: FixHandlerDeps): (text: string) => Promise<FixResponse> {
  const { storage, permissions, cache, fix = fixText } = deps;
  return async (text) => {
    // One read, so the provider and its key always come from the same moment.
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
      // Access is checked only when the API is called: cached results and text without letters
      // need no request.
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

/**
The tab messaging and script injection `sendStart` needs, so tests can pass fakes.
*/
export interface TabsApi {
  readonly sendMessage: (tabId: number, message: StartMessage, frameId: number) => Promise<void>;
  readonly injectContentScript: (tabId: number, frameId: number) => Promise<void>;
}

/**
Sends `voran:start` to a frame, injecting the content script first if the tab predates install.
*/
export async function sendStart(
  tabs: TabsApi,
  tabId: number,
  frameId: number,
  message: StartMessage,
): Promise<void> {
  try {
    await tabs.sendMessage(tabId, message, frameId);
  } catch (error) {
    // Only a missing content script (tab predates install) warrants injection.
    if (!(error instanceof Error) || !error.message.includes('Receiving end does not exist')) {
      throw error;
    }
    await tabs.injectContentScript(tabId, frameId);
    await tabs.sendMessage(tabId, message, frameId);
  }
}

/**
The part of `chrome.runtime.onMessage` used here. `@types/chrome` types the listener as returning
void, but the browser sends a returned promise as the reply (Chrome 148, Firefox).
*/
export interface MessageEventApi {
  readonly addListener: (listener: (message: unknown) => Promise<FixResponse> | undefined) => void;
}

/**
What `listenForRequests` runs for each kind of request.
*/
export interface RequestActions {
  readonly fix: (text: string) => Promise<FixResponse>;
  readonly openOptions: () => void;
}

/**
Answers content script requests: replies to `voran:fix`; other messages get no reply.
*/
export function listenForRequests(event: MessageEventApi, actions: RequestActions): void {
  event.addListener((raw): Promise<FixResponse> | undefined => {
    const parsed = backgroundRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return undefined;
    }
    const message = parsed.data;
    if (message.type === 'voran:open-options') {
      actions.openOptions();
      return undefined;
    }
    return actions.fix(message.text);
  });
}
