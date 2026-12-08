import { type DiffSegment, inlineDiff } from './diff';
import { type Segment, isChangedSegment } from './messages';

const CSS = `
:host { all: initial; }
.dialog {
  box-sizing: border-box; width: min(720px, calc(100vw - 32px)); max-width: none;
  max-height: calc(100dvh - 32px); margin: auto;
  padding: 16px 20px; overflow: auto; border-radius: 10px;
  font: 14px/1.45 system-ui, sans-serif; color-scheme: light dark;
  background: Canvas; color: CanvasText;
  border: 1px solid color-mix(in srgb, CanvasText 30%, transparent);
  box-shadow: 0 0 0 1px light-dark(rgb(0 0 0 / 12%), rgb(255 255 255 / 22%)), 0 10px 40px rgb(0 0 0 / 35%);
}
.dialog[open] { display: flex; flex-direction: column; gap: 12px; }
.dialog:modal { overscroll-behavior: contain; }
.dialog::backdrop { background: rgb(0 0 0 / 45%); overscroll-behavior: contain; }
.dialog:focus { outline: none; }
h2 { margin: 0; font-size: 16px; }
.diff {
  margin: 0; padding: 10px 12px; overflow: auto; border-radius: 6px;
  border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);
  font: 14px/1.6 system-ui, sans-serif; white-space: pre-wrap; overflow-wrap: anywhere;
}
.add {
  background: rgb(46 160 67 / 25%); color: light-dark(#1a7f37, #7ee787);
  text-decoration: underline;
}
.remove {
  background: rgb(248 81 73 / 25%); color: light-dark(#b42318, #ff8a80);
  text-decoration: line-through;
}
.change { border-radius: 3px; cursor: help; }
.change:hover, .change:focus-visible {
  outline: 2px solid color-mix(in srgb, CanvasText 45%, transparent); outline-offset: 1px;
}
.tooltip {
  position: fixed; z-index: 1; max-width: min(320px, calc(100vw - 16px)); margin: 0;
  padding: 6px 10px; border-radius: 6px; font: 13px/1.4 system-ui, sans-serif;
  background: #202124; color: #fff; box-shadow: 0 4px 16px rgb(0 0 0 / 35%);
}
.tooltip[hidden] { display: none; }
/* Bridges the gap to the correction, so the pointer can move onto the tooltip without leaving it. */
.tooltip::before { content: ''; position: absolute; left: 0; right: 0; height: 6px; }
.tooltip[data-side='above']::before { top: 100%; }
.tooltip[data-side='below']::before { bottom: 100%; }
.message { margin: 0; }
.error { color: light-dark(#b42318, #ff8a80); }
.actions { display: flex; justify-content: flex-end; gap: 8px; }
button {
  padding: 6px 14px; border-radius: 6px; font: inherit; cursor: pointer;
  border: 1px solid color-mix(in srgb, CanvasText 30%, transparent);
  background: ButtonFace; color: ButtonText;
}
button:hover { background: color-mix(in srgb, ButtonFace 85%, CanvasText); }
button:focus-visible { outline: 2px solid #1a73e8; outline-offset: 2px; }
button.primary {
  padding: 8px 18px; font-weight: 600;
  background: #1a73e8; border-color: #1a73e8; color: #fff;
}
button.primary:hover { background: #1765cc; border-color: #1765cc; }
button.apply::before { content: '\\2713'; margin-right: 6px; }
.pending::before {
  content: ''; display: inline-block; width: 10px; height: 10px; margin-right: 8px;
  border: 2px solid #fff; border-right-color: transparent; border-radius: 50%;
  vertical-align: -1px; animation: spin 0.8s linear infinite;
}
.approval {
  position: fixed; inset: auto; margin: 0; padding: 0; border: 0; pointer-events: none;
  display: grid; place-items: center; width: 28px; height: 28px;
  border-radius: 50%; background: #1e8e3e; color: #fff;
  font: 700 16px system-ui, sans-serif; box-shadow: 0 4px 16px rgb(0 0 0 / 30%);
  animation: approve 1.6s ease-out forwards;
}
@keyframes approve {
  0% { opacity: 0; transform: translate(-50%, 6px); }
  15%, 75% { opacity: 1; transform: translate(-50%, 0); }
  100% { opacity: 0; transform: translate(-50%, -6px); }
}
@keyframes spin { to { rotate: 360deg; } }
@media (prefers-reduced-motion: reduce) {
  /* Slower, not stopped: it still shows that something is happening. */
  .pending::before { animation-duration: 6s; }
  .approval { animation: approve-static 1.6s steps(1) forwards; }
  @keyframes approve-static { 0%, 90% { opacity: 1; transform: translate(-50%, 0); } 100% { opacity: 0; transform: translate(-50%, 0); } }
}
.toast {
  position: fixed; inset: auto 16px 16px auto; margin: 0; border: 0;
  padding: 10px 14px; border-radius: 8px; font: 14px system-ui, sans-serif;
  background: #202124; color: #fff; box-shadow: 0 4px 16px rgb(0 0 0 / 35%);
}
.visually-hidden {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap;
}
`;

export interface ErrorAction {
  readonly label: string;
  readonly run: () => void;
}

// 'apply' only when the user chose to apply the correction; any other dismissal is 'cancel'.
export type CloseReason = 'apply' | 'cancel';

export interface Modal {
  // Resolves with how the user dismissed the dialog.
  readonly closed: Promise<CloseReason>;
  // `segments` carry the reason per correction; without them only the plain diff is shown.
  showResult: (original: string, fixed: string, segments: readonly Segment[]) => void;
  showError: (message: string, action?: ErrorAction) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  styleClass?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (styleClass !== undefined) {
    element.className = styleClass;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

// Replaced by `build.mjs` (true only in release builds) and `vitest.config.ts` (false).
declare const VORAN_RELEASE: boolean;

/**
Closed in release builds, so page scripts cannot read the correction or click Apply (the page
could otherwise use the user's API key as a free model and read its answers). Open in dev builds
and tests, where Playwright and Testing Library need to reach the dialog.
*/
export const SHADOW_MODE: ShadowRootMode = VORAN_RELEASE ? 'closed' : 'open';

function mountHost(doc: Document): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement('voran-root');
  const root = host.attachShadow({ mode: SHADOW_MODE });
  const style = doc.createElement('style');
  style.textContent = CSS;
  root.append(style);
  doc.documentElement.append(host);
  return { host, root };
}

const VISIBLE_WHITESPACE: Readonly<Record<string, string>> = {
  ' ': '·',
  '\t': '→',
  '\r': '␍',
  '\n': '↵\n',
};

/**
Whitespace-only changes would otherwise be invisible, so show them as glyphs.
*/
function visibleText(segment: DiffSegment): string {
  return segment.kind === 'equal' || segment.text.trim() !== ''
    ? segment.text
    : segment.text.replaceAll(/[ \t\r\n]/gu, (char) => VISIBLE_WHITESPACE[char] ?? char);
}

const SEGMENT_TAG = { add: 'ins', remove: 'del', equal: 'span' } as const;

function renderDiff(doc: Document, segments: readonly DiffSegment[]): HTMLElement {
  const container = el(doc, 'div', 'diff');
  container.dir = 'auto';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Corrected text');
  for (const segment of segments) {
    container.append(el(doc, SEGMENT_TAG[segment.kind], segment.kind, visibleText(segment)));
  }
  return container;
}

function renderSegments(doc: Document, segments: readonly Segment[]): HTMLElement {
  const container = el(doc, 'div', 'diff');
  container.dir = 'auto';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Corrected text');
  for (const segment of segments) {
    if (!isChangedSegment(segment)) {
      container.append(el(doc, 'span', 'equal', segment.text));
      continue;
    }
    const change = el(doc, 'span', 'change');
    change.tabIndex = 0;
    change.setAttribute('role', 'group');
    change.setAttribute('aria-label', `Correction: ${segment.original} → ${segment.fixed}`);
    change.dataset['reason'] = segment.reason;
    if (segment.original !== '') {
      const text = visibleText({ kind: 'remove', text: segment.original });
      change.append(el(doc, 'del', 'remove', text));
    }
    if (segment.fixed !== '') {
      change.append(el(doc, 'ins', 'add', visibleText({ kind: 'add', text: segment.fixed })));
    }
    container.append(change);
  }
  return container;
}

// Keep in step with the height of `.tooltip::before` in CSS.
const TOOLTIP_GAP_PX = 6;
const TOOLTIP_EDGE_PX = 8;
const HALF = 0.5;
const TOAST_MS = 3000;
const APPROVAL_MS = 1600;
// A live region must exist before its text changes, or screen readers may skip it.
const LIVE_REGION_DELAY_MS = 100;

interface AriaNotifier {
  ariaNotify: (announcement: string) => void;
}

function canAriaNotify(doc: Document): doc is Document & AriaNotifier {
  return 'ariaNotify' in doc && typeof doc.ariaNotify === 'function';
}

/**
Has a screen reader read `message`: with `ariaNotify()` where the browser has it (Chrome 141,
Firefox 150), else through a live region added to `root` empty and filled a moment later.
*/
function announce(doc: Document, root: ShadowRoot, message: string): void {
  if (canAriaNotify(doc)) {
    doc.ariaNotify(message);
    return;
  }
  const region = el(doc, 'span', 'visually-hidden');
  region.setAttribute('role', 'status');
  root.append(region);
  setTimeout(() => {
    region.textContent = message;
  }, LIVE_REGION_DELAY_MS);
}

/**
Shows a connected element in the top layer, above page dialogs and fullscreen elements.
*/
function showOnTop(element: HTMLElement): void {
  element.popover = 'manual';
  element.showPopover();
}

interface Tooltip {
  // Shows reasons for the corrections inside `diff` on hover and focus.
  readonly attach: (diff: HTMLElement) => void;
  readonly hide: () => void;
  readonly isShown: () => boolean;
}

/**
One shared tooltip for every correction. It is `position: fixed` so the dialog's scroll clipping
cannot cut it off. The pointer can move onto it (WCAG 1.4.13 "hoverable").
*/
function createTooltip(doc: Document, tooltip: HTMLElement): Tooltip {
  let current: HTMLElement | undefined;
  let pendingHide: ReturnType<typeof setTimeout> | undefined;

  function cancelHide(): void {
    clearTimeout(pendingHide);
    pendingHide = undefined;
  }
  // Leaving a correction or the tooltip hides it only if the pointer did not enter the other: the
  // browser fires that `mouseover` in the same task, before this timer.
  function hideSoon(): void {
    cancelHide();
    pendingHide = setTimeout(hide, 0);
  }
  function hide(): void {
    cancelHide();
    current?.removeAttribute('aria-describedby');
    current = undefined;
    tooltip.hidden = true;
  }
  function show(change: HTMLElement): void {
    cancelHide();
    if (change === current) {
      return;
    }
    hide();
    current = change;
    tooltip.textContent = change.dataset['reason'] ?? '';
    tooltip.dir = 'auto';
    tooltip.hidden = false;
    change.setAttribute('aria-describedby', tooltip.id);

    const rect = change.getBoundingClientRect();
    const viewWidth = doc.defaultView?.innerWidth ?? 0;
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const centred = rect.left + (rect.width - width) * HALF;
    const left = Math.max(TOOLTIP_EDGE_PX, Math.min(centred, viewWidth - width - TOOLTIP_EDGE_PX));
    const above = rect.top - height - TOOLTIP_GAP_PX;
    const fitsAbove = above >= TOOLTIP_EDGE_PX;
    tooltip.dataset['side'] = fitsAbove ? 'above' : 'below';
    tooltip.style.left = `${String(left)}px`;
    tooltip.style.top = `${String(fitsAbove ? above : rect.bottom + TOOLTIP_GAP_PX)}px`;
  }
  function changeAt(event: Event): HTMLElement | null {
    return event.target instanceof Element ? event.target.closest<HTMLElement>('.change') : null;
  }
  function onEnter(event: Event): void {
    const change = changeAt(event);
    if (change === null) {
      hide();
    } else {
      show(change);
    }
  }

  tooltip.addEventListener('mouseover', cancelHide);
  tooltip.addEventListener('mouseleave', hideSoon);
  return {
    attach: (diff): void => {
      diff.addEventListener('mouseover', onEnter);
      diff.addEventListener('focusin', onEnter);
      diff.addEventListener('mouseleave', hideSoon);
      diff.addEventListener('focusout', hide);
    },
    hide,
    isShown: (): boolean => tooltip.hidden === false,
  };
}

/**
Whether a keydown is a bare Enter typed inside the dialog, away from anything that handles Enter
itself: buttons click natively and a correction is only focused to read its reason. Enter while
composing (IME), held down, or with a modifier is never treated as "apply".
*/
function isPlainEnterInDialog(event: KeyboardEvent, dialog: HTMLElement): boolean {
  if (
    event.key !== 'Enter' ||
    event.isComposing ||
    event.repeat ||
    event.shiftKey ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey
  ) {
    return false;
  }
  const [origin] = event.composedPath();
  return (
    origin instanceof Element &&
    dialog.contains(origin) &&
    !(origin instanceof HTMLButtonElement) &&
    origin.closest('.change') === null
  );
}

/**
Whether a pointer event hit the dialog's backdrop: the event targets the dialog itself (as
`::backdrop` hits do) at a point outside the dialog's box.
*/
function isOnBackdrop(dialog: HTMLElement, event: PointerEvent): boolean {
  if (event.target !== dialog) {
    return false;
  }
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

function hasNativeLightDismiss(dialog: HTMLElement): boolean {
  return 'closedBy' in dialog;
}

/**
`closedby="any"` closes on a click outside in Chrome 134+ and Firefox 141+; older versions get the
same behaviour from a press and release both on the backdrop.
*/
function closeOnBackdropClick(dialog: HTMLElement, close: () => void): void {
  if (hasNativeLightDismiss(dialog)) {
    return;
  }
  let pressedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = isOnBackdrop(dialog, event);
  });
  dialog.addEventListener('pointerup', (event) => {
    if (pressedOnBackdrop && isOnBackdrop(dialog, event)) {
      close();
    }
    pressedOnBackdrop = false;
  });
}

const APPLY = 'apply';

export function createModal(doc: Document): Modal {
  const { host, root } = mountHost(doc);
  // A native modal dialog sits in the top layer (above page dialogs and fullscreen elements), makes
  // the page inert, keeps Tab inside, closes on Esc and returns focus when it closes.
  const dialog = el(doc, 'dialog', 'dialog');
  dialog.setAttribute('aria-label', 'Voran');
  dialog.setAttribute('closedby', 'any');
  // Focusable so a click on the dialog's text keeps keyboard focus (and Enter) inside it.
  dialog.tabIndex = -1;
  // Inside the dialog, so the backdrop does not cover it.
  const tooltipElement = el(doc, 'div', 'tooltip');
  tooltipElement.id = 'voran-tooltip';
  tooltipElement.setAttribute('role', 'tooltip');
  tooltipElement.hidden = true;
  const tooltip = createTooltip(doc, tooltipElement);
  dialog.append(tooltipElement);
  root.append(dialog);

  const { promise: closed, resolve: resolveClosed } = Promise.withResolvers<CloseReason>();
  // True while a correction is shown, so Enter applies it.
  let applyOnEnter = false;

  function close(reason: CloseReason): void {
    dialog.close(reason === 'apply' ? APPLY : '');
  }
  function onKeydown(event: KeyboardEvent): void {
    // The page removed the dialog without closing it.
    if (!dialog.isConnected) {
      doc.removeEventListener('keydown', onKeydown, { capture: true });
      return;
    }
    // The first Esc only hides the tooltip (WCAG 1.4.13 "dismissible"); cancelling the keydown
    // keeps the dialog open. Otherwise Esc is left to the dialog's own close request.
    if (event.key === 'Escape' && tooltip.isShown()) {
      event.preventDefault();
      event.stopPropagation();
      tooltip.hide();
      return;
    }
    if (!applyOnEnter || !isPlainEnterInDialog(event, dialog)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    close('apply');
  }
  // Every way of closing (buttons, Enter, Esc, a click outside) ends here.
  dialog.addEventListener('close', () => {
    doc.removeEventListener('keydown', onKeydown, { capture: true });
    host.remove();
    resolveClosed(dialog.returnValue === APPLY ? 'apply' : 'cancel');
  });
  doc.addEventListener('keydown', onKeydown, { capture: true });
  closeOnBackdropClick(dialog, () => {
    close('cancel');
  });
  dialog.showModal();

  function render(body: readonly HTMLElement[], extra?: ErrorAction, applies = false): void {
    // Only the primary button (or Enter) applies a correction; Cancel, Esc and a click outside
    // discard it.
    applyOnEnter = applies;
    const closeButton = el(
      doc,
      'button',
      applies ? 'primary apply' : 'primary',
      applies ? 'Apply correction' : 'Close',
    );
    closeButton.type = 'button';
    closeButton.autofocus = true;
    closeButton.addEventListener('click', () => {
      close(applies ? 'apply' : 'cancel');
    });
    const actions = el(doc, 'div', 'actions');
    if (extra !== undefined) {
      const extraButton = el(doc, 'button', undefined, extra.label);
      extraButton.addEventListener('click', extra.run);
      actions.append(extraButton);
    }
    if (applies) {
      const cancelButton = el(doc, 'button', undefined, 'Cancel');
      cancelButton.type = 'button';
      cancelButton.addEventListener('click', () => {
        close('cancel');
      });
      actions.append(cancelButton);
    }
    actions.append(closeButton);
    tooltip.hide();
    dialog.replaceChildren(el(doc, 'h2', undefined, 'Voran'), ...body, actions, tooltipElement);
    // The dialog opened before its content existed, so `autofocus` alone found nothing to focus.
    closeButton.focus();
  }

  return {
    closed,
    showResult: (original, fixed, segments): void => {
      const diff = inlineDiff(original, fixed);
      if (diff.length === 0) {
        render([el(doc, 'p', 'message', 'No corrections needed.')]);
        return;
      }
      if (segments.length === 0) {
        render([renderDiff(doc, diff)], undefined, true);
        return;
      }
      const container = renderSegments(doc, segments);
      tooltip.attach(container);
      render([container], undefined, true);
    },
    showError: (message, action): void => {
      render([el(doc, 'p', 'message error', message)], action);
    },
  };
}

export function showToast(doc: Document, message: string, durationMs: number = TOAST_MS): void {
  const { host, root } = mountHost(doc);
  const toast = el(doc, 'div', 'toast', message);
  root.append(toast);
  showOnTop(toast);
  announce(doc, root, message);
  setTimeout(() => {
    host.remove();
  }, durationMs);
}

/**
A viewport position in CSS pixels, e.g. where the user right-clicked.
*/
export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Anchor = Pick<DOMRectReadOnly, 'top' | 'left' | 'width' | 'height'>;

const EDGE_PX = 8;
// Keeps the indicator clear of the mouse cursor.
const POINTER_OFFSET_X_PX = 12;
const POINTER_OFFSET_Y_PX = 16;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(max, min));
}

function hasArea(at: Anchor): boolean {
  return at.width > 0 || at.height > 0;
}

/**
Non-modal "working" pill while a request is in flight. Returns a function that removes it.
Shown centred over the text when given an `Anchor`, next to the mouse for a `Point`, and in the
bottom-right corner otherwise.
*/
export function showPending(doc: Document, at?: Anchor | Point | null): () => void {
  const { host, root } = mountHost(doc);
  const pill = el(doc, 'div', 'toast pending', 'Checking…');
  root.append(pill);
  showOnTop(pill);
  announce(doc, root, 'Checking…');
  if (at !== undefined && at !== null && (!('width' in at) || hasArea(at))) {
    const view = doc.defaultView;
    const { width, height } = pill.getBoundingClientRect();
    const [wantedLeft, wantedTop] =
      'width' in at
        ? [at.left + (at.width - width) * HALF, at.top + (at.height - height) * HALF]
        : [at.x + POINTER_OFFSET_X_PX, at.y + POINTER_OFFSET_Y_PX];
    const left = clamp(wantedLeft, EDGE_PX, (view?.innerWidth ?? 0) - width - EDGE_PX);
    const top = clamp(wantedTop, EDGE_PX, (view?.innerHeight ?? 0) - height - EDGE_PX);
    pill.style.pointerEvents = 'none';
    pill.style.right = 'auto';
    pill.style.bottom = 'auto';
    pill.style.left = `${String(left)}px`;
    pill.style.top = `${String(top)}px`;
  }
  return (): void => {
    host.remove();
  };
}

const APPROVAL_SIZE_PX = 28;

/**
Green checkmark for text that needs no fix. Appears centred over the checked text when given an
`Anchor`, next to the mouse for a `Point`, and in the viewport centre otherwise.
*/
export function showApproval(
  doc: Document,
  at: Anchor | Point | null,
  durationMs: number = APPROVAL_MS,
): void {
  const { host, root } = mountHost(doc);
  const badge = el(doc, 'div', 'approval', '✓');
  // The announcement carries the meaning; the glyph is decoration.
  badge.setAttribute('aria-hidden', 'true');
  root.append(badge);
  showOnTop(badge);
  announce(doc, root, 'Text is correct');

  const view = doc.defaultView;
  const viewWidth = view?.innerWidth ?? 0;
  const viewHeight = view?.innerHeight ?? 0;
  const half = APPROVAL_SIZE_PX * HALF;
  let centreX = viewWidth * HALF;
  let top = viewHeight * HALF;
  if (at !== null && !('width' in at)) {
    centreX = at.x + POINTER_OFFSET_X_PX + half;
    top = at.y + POINTER_OFFSET_Y_PX;
  } else if (at !== null && hasArea(at)) {
    centreX = at.left + at.width * HALF;
    top = at.top + (at.height - APPROVAL_SIZE_PX) * HALF;
  }
  // The translate(-50%) in the animation centres the badge on `left`; keep that centre on screen.
  badge.style.left = `${String(clamp(centreX, EDGE_PX + half, viewWidth - EDGE_PX - half))}px`;
  badge.style.top = `${String(clamp(top, EDGE_PX, viewHeight - APPROVAL_SIZE_PX - EDGE_PX))}px`;
  badge.style.transformOrigin = 'center';
  setTimeout(() => {
    host.remove();
  }, durationMs);
}
