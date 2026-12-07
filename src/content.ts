import { runCorrection } from './flow';
import { type BackgroundRequest, type FixResponse, startMessageSchema } from './messages';
import type { Point } from './modal';
import { type Target, captureTarget } from './replace';

const LOADED_FLAG = '__voranLoaded';

async function requestFix(text: string): Promise<FixResponse> {
  const request: BackgroundRequest = { type: 'voran:fix', text };
  try {
    return await chrome.runtime.sendMessage<BackgroundRequest, FixResponse>(request);
  } catch {
    return {
      ok: false,
      error: 'Extension was reloaded. Reload this page and try again.',
      needsOptions: false,
    };
  }
}

async function openOptions(): Promise<void> {
  const request: BackgroundRequest = { type: 'voran:open-options' };
  try {
    await chrome.runtime.sendMessage(request);
  } catch {
    // Extension context is gone; nothing to do.
  }
}

function init(): void {
  const state: { target: Target | null; point: Point | null } = { target: null, point: null };

  // The selection must be captured at right-click time: opening the modal steals focus.
  document.addEventListener(
    'contextmenu',
    (event) => {
      state.target = captureTarget(document);
      state.point = { x: event.clientX, y: event.clientY };
    },
    { capture: true },
  );

  chrome.runtime.onMessage.addListener((raw: unknown) => {
    const parsed = startMessageSchema.safeParse(raw);
    if (!parsed.success) {
      return;
    }
    const message = parsed.data;
    const captured = state.target ?? captureTarget(document);
    const { point } = state;
    state.target = null;
    state.point = null;
    void runCorrection(
      document,
      {
        requestFix,
        openOptions: (): void => {
          void openOptions();
        },
      },
      message.selectionText,
      captured,
      point,
    );
  });
}

// The background worker may inject this script into a tab that already has it.
if (Reflect.get(globalThis, LOADED_FLAG) !== true) {
  Reflect.set(globalThis, LOADED_FLAG, true);
  init();
}
