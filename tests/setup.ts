import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';

afterEach(() => {
  document.body.replaceChildren();
});

beforeEach(() => {
  vi.stubGlobal('fetch', async (): Promise<Response> =>
    Promise.reject(new Error('Tests must not use the network: pass a mocked fetch.')),
  );
});

if (!('showPopover' in HTMLElement.prototype)) {
  Object.assign(HTMLElement.prototype, {
    showPopover: (): void => undefined,
    hidePopover: (): void => undefined,
  });
}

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
