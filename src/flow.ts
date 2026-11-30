import { MAX_INPUT_CHARS } from './constants';
import type { FixResponse } from './messages';
import {
  type Anchor,
  type ErrorAction,
  type Point,
  createModal,
  showApproval,
  showPending,
  showToast,
} from './modal';
import { type Target, anchorRect, applyReplacement } from './replace';

/**
How the content script reaches the background script, so tests can pass fakes.
*/
export interface FlowDeps {
  readonly requestFix: (text: string) => Promise<FixResponse>;
  readonly openOptions: () => void;
}

async function showErrorModal(doc: Document, message: string, action?: ErrorAction): Promise<void> {
  const modal = createModal(doc);
  modal.showError(message, action);
  await modal.closed;
}

// Status feedback is drawn over the selected text; the mouse position is the fallback when the
// selection has no usable box (e.g. it was cleared while waiting).
function statusSpot(doc: Document, target: Target, point: Point | null): Anchor | Point | null {
  const rect = anchorRect(doc, target);
  return rect !== null && (rect.width > 0 || rect.height > 0) ? rect : point;
}

/**
One correction from start to finish: checks the selection, asks for the fix, shows the result and applies it if the user accepts.
*/
export async function runCorrection(
  doc: Document,
  deps: FlowDeps,
  selectionText: string,
  captured: Target | null,
  point: Point | null,
): Promise<void> {
  const target: Target =
    captured === null || captured.original.trim() === ''
      ? { kind: 'readonly', original: selectionText }
      : captured;

  if (target.original.length > MAX_INPUT_CHARS) {
    await showErrorModal(doc, `Selection too long (max ${String(MAX_INPUT_CHARS)} characters).`);
    return;
  }

  const dismissPending = showPending(doc, statusSpot(doc, target, point));
  const response = await deps.requestFix(target.original);
  dismissPending();
  if (!response.ok) {
    await showErrorModal(
      doc,
      response.error,
      response.needsOptions ? { label: 'Open options', run: deps.openOptions } : undefined,
    );
    return;
  }

  const { fixed, segments, language: detected } = response.result;
  if (fixed === target.original) {
    showApproval(doc, statusSpot(doc, target, point));
    return;
  }

  const modal = createModal(doc);
  modal.showResult(target.original, fixed, segments, detected);
  if ((await modal.closed) !== 'apply') {
    return;
  }

  const outcome = await applyReplacement(doc, target, fixed);
  if (outcome === 'copied') {
    showToast(doc, 'Corrected text copied to clipboard.');
  } else if (outcome === 'failed') {
    showToast(doc, 'Could not replace the text.');
  }
}
