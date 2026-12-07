import { runCorrection } from './flow';
import {
  type BackgroundRequest,
  type FixResponse,
  fixResponseSchema,
  startMessageSchema,
} from './messages';
import type { Point } from './modal';
import { type Target, captureTarget } from './replace';

const LOADED_FLAG = '__voranLoaded';

// No reachable background, or no valid answer from it (e.g. undefined after an extension reload).
const RELOADED: FixResponse = {
  ok: false,
  error: 'Extension was reloaded. Reload this page and try again.',
  needsOptions: false,
};

// The background's raw answer, or undefined when the extension context is gone.
async function sendFix(request: BackgroundRequest): Promise<unknown> {
  try {
    return await chrome.runtime.sendMessage<BackgroundRequest, unknown>(request);
  } catch {
    return undefined;
  }
}

async function requestFix(text: string): Promise<FixResponse> {
  const response = fixResponseSchema.safeParse(await sendFix({ type: 'voran:fix', text }));
  return response.success ? response.data : RELOADED;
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
