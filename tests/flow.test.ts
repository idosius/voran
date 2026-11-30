import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_INPUT_CHARS } from '../src/constants';
import { type FlowDeps, runCorrection } from '../src/flow';
import type { FixResponse, FixResult } from '../src/messages';
import { type Target, captureTarget } from '../src/replace';
import { hosts, shadowRoot } from './helpers';

const corrected: FixResult = {
  fixed: 'Ich bin müde.',
  segments: [
    { text: 'Ich ' },
    { original: 'bim', fixed: 'bin', reason: 'spelling' },
    { text: ' müde.' },
  ],
};

function fakeDeps(response: FixResponse): FlowDeps & {
  requestFix: ReturnType<typeof vi.fn<FlowDeps['requestFix']>>;
  openOptions: ReturnType<typeof vi.fn<FlowDeps['openOptions']>>;
} {
  return {
    requestFix: vi.fn<FlowDeps['requestFix']>(async () => Promise.resolve(response)),
    openOptions: vi.fn<FlowDeps['openOptions']>(),
  };
}

function selectedTextarea(): Target {
  const value = 'Ich bim müde.';
  const area = document.createElement('textarea');
  area.setAttribute('aria-label', 'Message');
  area.value = value;
  document.body.append(area);
  area.focus();
  area.setSelectionRange(0, value.length);
  const target = captureTarget(document);
  if (target === null) {
    throw new Error('nothing selected');
  }
  return target;
}

function dialog(): HTMLElement {
  return within(shadowRoot()).getByRole('dialog');
}

/**
Deps whose fix request stays pending until `resolve` is called.
*/
function pendingDeps(): { deps: FlowDeps; resolve: (response: FixResponse) => void } {
  const { promise, resolve } = Promise.withResolvers<FixResponse>();
  return { deps: { requestFix: async () => promise, openOptions: (): void => undefined }, resolve };
}

function echoDeps(): FlowDeps & { requestFix: ReturnType<typeof vi.fn<FlowDeps['requestFix']>> } {
  return {
    requestFix: vi.fn<FlowDeps['requestFix']>(async (text) =>
      Promise.resolve({ ok: true, result: { fixed: text, segments: [] } }),
    ),
    openOptions: (): void => undefined,
  };
}

beforeEach(() => {
  for (const host of hosts()) {
    host.remove();
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'execCommand');
});

describe('runCorrection', () => {
  it('refuses a selection that is too long without asking for a fix', async () => {
    const user = userEvent.setup();
    const deps = fakeDeps({ ok: true, result: corrected });
    const done = runCorrection(document, deps, 'a'.repeat(MAX_INPUT_CHARS + 1), null, null);

    expect(
      within(dialog()).getByText(`Selection too long (max ${String(MAX_INPUT_CHARS)} characters).`),
    ).toBeVisible();
    await user.click(within(dialog()).getByRole('button', { name: 'Close' }));
    await done;
    expect(deps.requestFix).not.toHaveBeenCalled();
    expect(hosts()).toHaveLength(0);
  });

  it('shows "Checking…" while waiting and removes it with the answer', async () => {
    const { deps, resolve } = pendingDeps();
    const done = runCorrection(document, deps, 'Gut.', null, { x: 10, y: 20 });

    expect(within(shadowRoot()).getByRole('status')).toHaveTextContent('Checking…');
    resolve({ ok: true, result: { fixed: 'Gut.', segments: [] } });
    await done;
    expect(within(shadowRoot()).queryByText('Checking…')).not.toBeInTheDocument();
  });

  it('shows the pending pill next to the mouse when the selection has no box', async () => {
    const { deps, resolve } = pendingDeps();
    const done = runCorrection(document, deps, 'Gut.', null, { x: 10, y: 20 });

    expect(within(shadowRoot()).getByRole('status')).toHaveStyle({ left: '22px', top: '36px' });
    resolve({ ok: true, result: { fixed: 'Gut.', segments: [] } });
    await done;
  });

  it('centres the pending pill over a selection that has a box', async () => {
    const target = selectedTextarea();
    vi.spyOn(
      screen.getByRole('textbox', { name: 'Message' }),
      'getBoundingClientRect',
    ).mockReturnValue(DOMRect.fromRect({ x: 100, y: 300, width: 200, height: 20 }));
    const { deps, resolve } = pendingDeps();
    const done = runCorrection(document, deps, '', target, { x: 10, y: 20 });

    expect(within(shadowRoot()).getByRole('status')).toHaveStyle({ left: '200px', top: '310px' });
    resolve({ ok: true, result: { fixed: 'Ich bim müde.', segments: [] } });
    await done;
  });

  it('sends the captured text, falling back to the menu text for a blank capture', async () => {
    const deps = echoDeps();
    await runCorrection(document, deps, 'Ich bim müde.', selectedTextarea(), null);
    expect(deps.requestFix).toHaveBeenLastCalledWith('Ich bim müde.');

    await runCorrection(document, deps, 'Gut.', { kind: 'readonly', original: '  ' }, null);
    expect(deps.requestFix).toHaveBeenLastCalledWith('Gut.');

    await runCorrection(document, deps, 'Gut', null, null);
    expect(deps.requestFix).toHaveBeenLastCalledWith('Gut');
  });

  it('offers the options page for an error that needs it', async () => {
    const user = userEvent.setup();
    const deps = fakeDeps({ ok: false, error: 'No Anthropic API key set.', needsOptions: true });
    const done = runCorrection(document, deps, 'Helo', null, null);
    await vi.waitFor(() => {
      expect(within(dialog()).getByText('No Anthropic API key set.')).toBeVisible();
    });

    await user.click(within(dialog()).getByRole('button', { name: 'Open options' }));
    expect(deps.openOptions).toHaveBeenCalledOnce();
    await user.click(within(dialog()).getByRole('button', { name: 'Close' }));
    await done;
  });

  it('shows other errors without an options button', async () => {
    const user = userEvent.setup();
    const deps = fakeDeps({ ok: false, error: 'Rate limited.', needsOptions: false });
    const done = runCorrection(document, deps, 'Helo', null, null);
    await vi.waitFor(() => {
      expect(within(dialog()).getByText('Rate limited.')).toBeVisible();
    });

    expect(
      within(dialog()).queryByRole('button', { name: 'Open options' }),
    ).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await done;
  });

  it('shows a checkmark instead of a dialog for text that needs no fix', async () => {
    const deps = fakeDeps({ ok: true, result: { fixed: 'Gut.', segments: [] } });
    await runCorrection(document, deps, 'Gut.', null, null);

    expect(
      within(shadowRoot()).getByRole('status', { name: 'Text is correct' }),
    ).toBeInTheDocument();
    expect(within(shadowRoot()).queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('replaces the selected text when the correction is applied', async () => {
    const user = userEvent.setup();
    const target = selectedTextarea();
    const done = runCorrection(
      document,
      fakeDeps({ ok: true, result: corrected }),
      '',
      target,
      null,
    );
    await vi.waitFor(() => {
      expect(within(dialog()).getByRole('group', { name: 'Correction: bim → bin' })).toBeVisible();
    });

    await user.click(within(dialog()).getByRole('button', { name: 'Apply correction' }));
    await done;
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Ich bin müde.');
    expect(hosts()).toHaveLength(0);
  });

  it('shows the detected language', async () => {
    const user = userEvent.setup();
    const result: FixResult = { ...corrected, language: 'German' };
    const done = runCorrection(
      document,
      fakeDeps({ ok: true, result }),
      'Ich bim müde.',
      null,
      null,
    );
    await vi.waitFor(() => {
      expect(within(dialog()).getByText('Detected language: German')).toBeVisible();
    });
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await done;
  });

  it('leaves the text alone when the correction is cancelled', async () => {
    const user = userEvent.setup();
    const target = selectedTextarea();
    const done = runCorrection(
      document,
      fakeDeps({ ok: true, result: corrected }),
      '',
      target,
      null,
    );
    await vi.waitFor(() => {
      expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toBeVisible();
    });

    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await done;
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Ich bim müde.');
    expect(hosts()).toHaveLength(0);
  });

  it('copies a correction of read-only text and says so', async () => {
    const user = userEvent.setup();
    const done = runCorrection(
      document,
      fakeDeps({ ok: true, result: corrected }),
      'Ich bim müde.',
      null,
      null,
    );
    await vi.waitFor(() => {
      expect(within(dialog()).getByRole('button', { name: 'Apply correction' })).toBeVisible();
    });

    await user.click(within(dialog()).getByRole('button', { name: 'Apply correction' }));
    await done;
    await expect(navigator.clipboard.readText()).resolves.toBe('Ich bin müde.');
    expect(
      within(shadowRoot()).getByText('Corrected text copied to clipboard.'),
    ).toBeInTheDocument();
  });

  it('says so when the text can be neither replaced nor copied', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
    const done = runCorrection(
      document,
      fakeDeps({ ok: true, result: corrected }),
      'Ich bim müde.',
      null,
      null,
    );
    await vi.waitFor(() => {
      expect(within(dialog()).getByRole('button', { name: 'Apply correction' })).toBeVisible();
    });

    await user.keyboard('{Enter}');
    await done;
    expect(within(shadowRoot()).getByText('Could not replace the text.')).toBeInTheDocument();
  });
});
