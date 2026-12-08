import { createFixCache } from './cache';
import { MENU_ID } from './constants';
import { type TabsApi, createFixHandler, sendStart } from './fixhandler';
import { type FixResponse, backgroundRequestSchema } from './messages';

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Fix text with Voran',
    contexts: ['selection'],
  });
  if (reason === 'install') {
    void chrome.runtime.openOptionsPage();
  }
});

const tabs: TabsApi = {
  sendMessage: async (tabId, message, frameId): Promise<void> => {
    await chrome.tabs.sendMessage(tabId, message, { frameId });
  },
  injectContentScript: async (tabId, frameId): Promise<void> => {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ['content.js'],
    });
  },
};

async function startCorrection(
  tabId: number,
  frameId: number,
  selectionText: string,
): Promise<void> {
  await Promise.allSettled([
    sendStart(tabs, tabId, frameId, { type: 'voran:start', selectionText }),
  ]);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || tab?.id === undefined) {
    return;
  }
  void startCorrection(tab.id, info.frameId ?? 0, info.selectionText ?? '');
});

const fixCache = createFixCache(chrome.storage.session);

const handleFix = createFixHandler({
  storage: chrome.storage.local,
  permissions: chrome.permissions,
  cache: fixCache,
});

function onMessage(raw: unknown): Promise<FixResponse> | undefined {
  const parsed = backgroundRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return undefined;
  }
  const message = parsed.data;
  if (message.type === 'voran:open-options') {
    void chrome.runtime.openOptionsPage();
    return undefined;
  }
  return handleFix(message.text);
}

const onMessageEvent: chrome.events.Event<(message: unknown) => Promise<FixResponse> | undefined> =
  chrome.runtime.onMessage;
onMessageEvent.addListener(onMessage);
