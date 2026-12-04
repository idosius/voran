import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

afterEach(() => {
  document.body.replaceChildren();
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
