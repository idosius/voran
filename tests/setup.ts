import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';

afterEach(() => {
  document.body.replaceChildren();
});

// Tests never reach the live Anthropic or OpenAI APIs: code that falls back to the global fetch fails
// here instead of spending money. Pass a mocked fetch. Stubbed before every test, because a test's
// `vi.unstubAllGlobals()` also removes this stub.
beforeEach(() => {
  vi.stubGlobal('fetch', async (): Promise<Response> =>
    Promise.reject(new Error('Tests must not use the network: pass a mocked fetch.')),
  );
});

// Happy-dom lacks the Popover API. The top layer has no visible effect in a test DOM, so showing and
// hiding only need to exist.
if (!('showPopover' in HTMLElement.prototype)) {
  Object.assign(HTMLElement.prototype, {
    showPopover: (): void => undefined,
    hidePopover: (): void => undefined,
  });
}

// The test DOM's `showModal()` only sets `open`. Browsers turn an Escape keydown that nobody cancelled
// into a close request for the modal dialog: a cancelable `cancel` event, then `close()`. Focus is
// always inside an open modal dialog, so the dialog is on the event's path.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) {
    return;
  }
  const dialog = event
    .composedPath()
    .find((target) => target instanceof HTMLDialogElement && target.open);
  if (
    dialog instanceof HTMLDialogElement &&
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
  ) {
    dialog.close();
  }
});
