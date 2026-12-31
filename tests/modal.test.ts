import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModal, showApproval, showPending, showToast } from '../src/modal';
import { hosts, shadowRoot, stubAriaNotify, stubPillBox, unstubAriaNotify } from './helpers';

function pixels(value: string): number {
  return Number(value.replace('px', ''));
}

describe('modal', () => {
  beforeEach(() => {
    for (const host of hosts()) {
      host.remove();
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe(createModal, () => {
    it('renders a diff as text, never as HTML', () => {
      const modal = createModal(document);
      modal.showResult('a <img src=x onerror=alert(1)>', 'b <b>', []);

      const view = within(shadowRoot());

      expect(view.queryByRole('img')).not.toBeInTheDocument();
      expect(view.getAllByRole('deletion')[0]).toHaveTextContent('a');
      expect(view.getAllByRole('insertion')[0]).toHaveTextContent('b');
      expect(view.getByRole('group', { name: 'Corrected text' })).toHaveTextContent(
        '<img src=x onerror=alert(1)',
      );
    });

    it('keeps text left-to-right on a right-to-left page', () => {
      document.documentElement.dir = 'rtl';
      createModal(document).showResult('Hello world.', 'Hello, world.', []);
      document.documentElement.removeAttribute('dir');

      expect(within(shadowRoot()).getByRole('group', { name: 'Corrected text' })).toHaveAttribute(
        'dir',
        'auto',
      );
    });

    it('shows whitespace-only changes as visible glyphs', () => {
      const modal = createModal(document);
      modal.showResult('a  b', 'a\tb\n', []);
      const view = within(shadowRoot());

      expect(view.getByRole('deletion')).toHaveTextContent('··');
      expect(view.getByText(/→/u, { selector: 'ins' })).toBeInTheDocument();
    });

    it('shows no list and no hover targets without segments', () => {
      const modal = createModal(document);
      modal.showResult('a', 'b', []);
      const view = within(shadowRoot());

      expect(view.queryByRole('list')).not.toBeInTheDocument();
      expect(view.queryByRole('group', { name: /^Correction:/u })).not.toBeInTheDocument();
    });

    describe('reason tooltip', () => {
      const SEGMENTS = [
        { text: 'Die Kinder ' },
        { original: 'spielt', fixed: 'spielen', reason: 'verb <i>agreement</i>' },
        { text: '.' },
      ];

      function open(): { change: HTMLElement; tooltip: HTMLElement } {
        const modal = createModal(document);
        modal.showResult('Die Kinder spielt.', 'Die Kinder spielen.', SEGMENTS);
        const view = within(shadowRoot());
        return {
          change: view.getByRole('group', { name: 'Correction: spielt → spielen' }),
          tooltip: view.getByRole('tooltip', { hidden: true }),
        };
      }

      it('wraps each correction, with the mistake and the fix, and no bullet list', () => {
        const { change } = open();
        const view = within(shadowRoot());

        expect(view.getByRole('deletion')).toHaveTextContent('spielt');
        expect(view.getByRole('insertion')).toHaveTextContent('spielen');
        expect(change).toHaveAttribute('tabindex', '0');
        expect(view.queryByRole('list')).not.toBeInTheDocument();
        expect(view.getByRole('group', { name: 'Corrected text' })).toHaveTextContent(
          /^Die Kinder spieltspielen\.$/u,
        );
      });

      it('is hidden until hovered, then shows the reason as text', async () => {
        const user = userEvent.setup();
        const { change, tooltip } = open();

        expect(tooltip).not.toBeVisible();

        await user.hover(within(shadowRoot()).getByRole('deletion'));

        expect(tooltip).toBeVisible();
        expect(tooltip).toHaveTextContent('verb <i>agreement</i>');
        expect(
          within(shadowRoot()).queryByText('agreement', { selector: 'i' }),
        ).not.toBeInTheDocument();
        expect(change).toHaveAttribute('aria-describedby', tooltip.id);

        await user.hover(within(shadowRoot()).getByRole('insertion'));

        expect(tooltip).toBeVisible();
      });

      it('hides when the pointer leaves the text or moves to unchanged text', async () => {
        const user = userEvent.setup();
        const { change, tooltip } = open();
        await user.hover(change);
        await user.hover(within(shadowRoot()).getByText('Die Kinder'));

        expect(tooltip).not.toBeVisible();
        expect(change).not.toHaveAttribute('aria-describedby');

        await user.hover(change);
        await user.unhover(within(shadowRoot()).getByRole('group', { name: 'Corrected text' }));

        expect(tooltip).not.toBeVisible();
      });

      it('sits above the correction, or below it when there is no room above', async () => {
        const user = userEvent.setup();
        const { change, tooltip } = open();
        vi.spyOn(tooltip, 'offsetWidth', 'get').mockReturnValue(80);
        vi.spyOn(tooltip, 'offsetHeight', 'get').mockReturnValue(30);
        const box = vi.spyOn(change, 'getBoundingClientRect');
        box.mockReturnValue(new DOMRect(100, 300, 50, 20));
        await user.hover(change);

        // Centred on the correction, with its bottom edge 6px above the correction's top.
        expect(tooltip).toHaveStyle({ left: '85px', top: '264px' });
        expect(tooltip).toHaveAttribute('data-side', 'above');

        await user.unhover(within(shadowRoot()).getByRole('group', { name: 'Corrected text' }));
        // The 30px tooltip and its gap would leave 4px above, less than the 8px margin.
        box.mockReturnValue(new DOMRect(100, 40, 50, 20));
        await user.hover(change);

        expect(tooltip).toHaveStyle({ top: '66px' });
        expect(tooltip).toHaveAttribute('data-side', 'below');
      });

      it('stays in place while the pointer moves within one correction', async () => {
        const user = userEvent.setup();
        const { change, tooltip } = open();
        await user.hover(within(shadowRoot()).getByRole('deletion'));
        const box = vi.spyOn(change, 'getBoundingClientRect');
        await user.hover(within(shadowRoot()).getByRole('insertion'));

        expect(box).not.toHaveBeenCalled();
        expect(tooltip).toBeVisible();
      });

      it('stays while the pointer moves onto it and hides when it leaves', async () => {
        const user = userEvent.setup();
        const { change, tooltip } = open();
        await user.hover(change);
        await user.hover(tooltip);

        expect(tooltip).toBeVisible();

        await user.hover(change);

        expect(tooltip).toBeVisible();

        await user.hover(tooltip);
        await user.hover(within(shadowRoot()).getByRole('heading', { name: 'Voran' }));

        expect(tooltip).not.toBeVisible();
      });

      it('sits inside the dialog, so the backdrop does not cover it', () => {
        const { tooltip } = open();

        expect(within(shadowRoot()).getByRole('dialog')).toContainElement(tooltip);
      });

      it('closes on the first Escape and leaves the dialog for the second', async () => {
        const user = userEvent.setup();
        const { change, tooltip } = open();
        await user.hover(change);
        await user.keyboard('{Escape}');

        expect(tooltip).not.toBeVisible();
        expect(hosts()).toHaveLength(1);

        await user.keyboard('{Escape}');

        expect(hosts()).toHaveLength(0);
      });

      it('lets go of Escape once the page removes the dialog', async () => {
        const user = userEvent.setup();
        const { change } = open();
        await user.hover(change);
        for (const host of hosts()) {
          host.remove();
        }
        const pageHandler = vi.fn<(event: KeyboardEvent) => void>();
        document.addEventListener('keydown', pageHandler);
        await user.keyboard('{Escape}');
        document.removeEventListener('keydown', pageHandler);

        expect(pageHandler).toHaveBeenCalledWith(
          expect.objectContaining({ defaultPrevented: false }),
        );
      });

      it('shows on keyboard focus and hides on blur', () => {
        const { change, tooltip } = open();
        change.focus();

        expect(tooltip).toBeVisible();

        change.blur();

        expect(tooltip).not.toBeVisible();
      });
    });

    it('shows a pure insertion and a pure deletion with only their own part', () => {
      createModal(document).showResult('Ich weiß dass das das geht', 'Ich weiß, dass das geht', [
        { text: 'Ich weiß' },
        { original: '', fixed: ',', reason: 'comma' },
        { text: ' dass ' },
        { original: 'das ', fixed: '', reason: 'repeated word' },
        { text: 'das geht' },
      ]);
      const view = within(shadowRoot());
      const insertion = view.getByRole('group', { name: 'Correction: → ,' });

      expect(within(insertion).getByRole('insertion')).toHaveTextContent(',');
      expect(within(insertion).queryByRole('deletion')).not.toBeInTheDocument();

      const deletion = view.getByRole('group', { name: 'Correction: das →' });

      expect(within(deletion).getByRole('deletion')).toHaveTextContent('das');
      expect(within(deletion).queryByRole('insertion')).not.toBeInTheDocument();
    });

    it('says so when nothing changed', () => {
      const modal = createModal(document);
      modal.showResult('a', 'a', []);

      expect(within(shadowRoot()).getByText('No corrections needed.')).toBeInTheDocument();
    });

    it('applies via the Apply correction button', async () => {
      const user = userEvent.setup();
      const modal = createModal(document);
      modal.showResult('a', 'b', []);
      await user.click(within(shadowRoot()).getByRole('button', { name: 'Apply correction' }));

      await expect(modal.closed).resolves.toBe('apply');
      expect(hosts()).toHaveLength(0);
    });

    it.each([
      ['plain diff', []],
      ['segments', [{ original: 'a', fixed: 'b', reason: 'r' }]],
    ])('cancels via the Cancel button (%s)', async (_name, segments) => {
      const user = userEvent.setup();
      const modal = createModal(document);
      modal.showResult('a', 'b', segments);

      expect(
        within(shadowRoot())
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toStrictEqual(['Cancel', 'Apply correction']);

      await user.click(within(shadowRoot()).getByRole('button', { name: 'Cancel' }));

      await expect(modal.closed).resolves.toBe('cancel');
      expect(hosts()).toHaveLength(0);
    });

    describe('enter', () => {
      const SEGMENTS = [{ original: 'a', fixed: 'b', reason: 'r' }];

      it('applies when focus is in the dialog', async () => {
        const user = userEvent.setup();
        const modal = createModal(document);
        modal.showResult('a', 'b', SEGMENTS);
        await user.click(within(shadowRoot()).getByRole('heading', { name: 'Voran' }));
        await user.keyboard('{Enter}');

        await expect(modal.closed).resolves.toBe('apply');
        expect(hosts()).toHaveLength(0);
      });

      it('ignores modifiers, IME composition and a focused correction', async () => {
        const user = userEvent.setup();
        const modal = createModal(document);
        modal.showResult('a', 'b', SEGMENTS);
        await user.click(within(shadowRoot()).getByRole('heading', { name: 'Voran' }));
        await user.keyboard('{Shift>}{Enter}{/Shift}{Control>}{Enter}{/Control}');
        await user.keyboard('{Alt>}{Enter}{/Alt}{Meta>}{Enter}{/Meta}');
        await user.click(within(shadowRoot()).getByRole('group', { name: 'Correction: a → b' }));
        await user.keyboard('{Enter}');

        expect(hosts()).toHaveLength(1);
      });

      it('ignores Enter while an IME is composing', async () => {
        const user = userEvent.setup();
        const modal = createModal(document);
        modal.showResult('a', 'b', SEGMENTS);
        const heading = within(shadowRoot()).getByRole('heading', { name: 'Voran' });
        await user.click(heading);
        // The user-event library cannot start an IME composition, so send the event the browser would.
        heading.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
        );

        expect(hosts()).toHaveLength(1);
      });

      it('leaves Enter in the page alone', async () => {
        const user = userEvent.setup();
        const page = document.createElement('textarea');
        page.setAttribute('aria-label', 'Page field');
        document.body.append(page);
        const modal = createModal(document);
        modal.showResult('a', 'b', SEGMENTS);
        await user.click(screen.getByRole('textbox', { name: 'Page field' }));
        await user.keyboard('x{Enter}y');

        expect(screen.getByRole('textbox', { name: 'Page field' })).toHaveValue('x\ny');
        expect(hosts()).toHaveLength(1);

        page.remove();
      });

      it('cancels via a focused Cancel button', async () => {
        const user = userEvent.setup();
        const modal = createModal(document);
        modal.showResult('a', 'b', []);
        // Press without release focuses the button without clicking it.
        await user.pointer({
          keys: '[MouseLeft>]',
          target: within(shadowRoot()).getByRole('button', { name: 'Cancel' }),
        });
        await user.keyboard('{Enter}');

        await expect(modal.closed).resolves.toBe('cancel');
      });
    });

    it('closes without applying when nothing changed', async () => {
      const user = userEvent.setup();
      const modal = createModal(document);
      modal.showResult('a', 'a', []);

      expect(within(shadowRoot()).getAllByRole('button')).toHaveLength(1);

      await user.click(within(shadowRoot()).getByRole('button', { name: 'Close' }));

      await expect(modal.closed).resolves.toBe('cancel');
    });

    it('labels the primary button by what it does', () => {
      const modal = createModal(document);
      modal.showResult('a', 'b', []);

      expect(
        within(shadowRoot()).getByRole('button', { name: 'Apply correction' }),
      ).toBeInTheDocument();

      modal.showResult('a', 'a', []);

      expect(within(shadowRoot()).getByRole('button', { name: 'Close' })).toBeInTheDocument();
    });

    it('draws a visible border around the dialog', () => {
      createModal(document);
      const css = within(shadowRoot()).getByText(/\.dialog/u, { selector: 'style', ignore: false });

      expect(css).toHaveTextContent(/\.dialog\s*\{[^}]*border: 1px solid/u);
    });

    it('cancels on Escape and removes the listener', async () => {
      const user = userEvent.setup();
      const modal = createModal(document);
      modal.showResult('a', 'b', []);
      await user.keyboard('{Escape}');

      await expect(modal.closed).resolves.toBe('cancel');
      expect(hosts()).toHaveLength(0);

      // A leftover listener would swallow the page's own Escape handling.
      const pageHandler = vi.fn<() => void>();
      document.addEventListener('keydown', pageHandler);
      await user.keyboard('{Escape}');
      document.removeEventListener('keydown', pageHandler);

      expect(pageHandler).toHaveBeenCalledExactlyOnceWith(expect.any(KeyboardEvent));
    });

    it('opens as a modal dialog with the primary button focused', async () => {
      const user = userEvent.setup();
      const modal = createModal(document);
      modal.showResult('a', 'b', []);
      const dialog = within(shadowRoot()).getByRole('dialog', { name: 'Voran' });

      expect(dialog).toHaveAttribute('open');
      expect(dialog).toHaveAttribute('closedby', 'any');

      // Enter on the focused primary button clicks it.
      await user.keyboard('{Enter}');

      await expect(modal.closed).resolves.toBe('apply');
    });

    const DIALOG_BOX = new DOMRect(100, 100, 400, 300);
    const INSIDE = { clientX: 150, clientY: 150 };
    const OUTSIDE = { clientX: 50, clientY: 50 };

    it('cancels on a press and release outside the dialog, without closedby support', async () => {
      const user = userEvent.setup();
      const modal = createModal(document);
      modal.showResult('a', 'b', []);
      const dialog = within(shadowRoot()).getByRole('dialog');
      vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(DIALOG_BOX);
      await user.click(within(dialog).getByRole('heading', { name: 'Voran' }));
      await user.pointer({ keys: '[MouseLeft]', target: dialog, coords: INSIDE });
      // Pressed outside but released inside, e.g. a text selection dragged out: not a click outside.
      await user.pointer([
        { keys: '[MouseLeft>]', target: dialog, coords: OUTSIDE },
        { keys: '[/MouseLeft]', target: within(dialog).getByRole('heading', { name: 'Voran' }) },
      ]);

      expect(hosts()).toHaveLength(1);

      await user.pointer({ keys: '[MouseLeft]', target: dialog, coords: OUTSIDE });

      await expect(modal.closed).resolves.toBe('cancel');
      expect(hosts()).toHaveLength(0);
    });

    it('leaves a click outside to closedby where the browser has it', async () => {
      const user = userEvent.setup();
      Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', {
        configurable: true,
        value: 'any',
      });
      try {
        createModal(document).showResult('a', 'b', []);
        const dialog = within(shadowRoot()).getByRole('dialog');
        vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(DIALOG_BOX);
        await user.pointer({ keys: '[MouseLeft]', target: dialog, coords: OUTSIDE });

        expect(hosts()).toHaveLength(1);
      } finally {
        Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy');
      }
    });

    it('shows an error with an optional action', async () => {
      const user = userEvent.setup();
      const modal = createModal(document);
      const run = vi.fn<(event?: MouseEvent) => void>();
      modal.showError('No API key set.', { label: 'Open options', run });

      expect(within(shadowRoot()).getByText('No API key set.')).toBeInTheDocument();
      expect(
        within(shadowRoot())
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toStrictEqual(['Open options', 'Close']);

      await user.click(within(shadowRoot()).getByRole('button', { name: 'Open options' }));

      expect(run).toHaveBeenCalledExactlyOnceWith(expect.any(MouseEvent));

      modal.showError('Plain error');

      expect(within(shadowRoot()).getAllByRole('button')).toHaveLength(1);
    });
  });

  describe(showToast, () => {
    it('shows then removes the toast', () => {
      vi.useFakeTimers();
      showToast(document, 'Copied', 1000);

      expect(within(shadowRoot()).getByText('Copied')).toBeInTheDocument();

      vi.advanceTimersByTime(1000);

      expect(hosts()).toHaveLength(0);
    });
  });

  describe(showPending, () => {
    it('shows a non-modal pill until dismissed', () => {
      const dismiss = showPending(document);
      const view = within(shadowRoot());

      expect(view.getByText('Checking…')).toBeInTheDocument();
      expect(view.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view.getByText('Checking…')).not.toHaveAttribute('style');

      dismiss();

      expect(hosts()).toHaveLength(0);
    });

    it('appears next to the mouse when a point is given', () => {
      const dismiss = showPending(document, { x: 100, y: 200 });

      expect(within(shadowRoot()).getByText('Checking…')).toHaveStyle({
        left: '112px',
        top: '216px',
        bottom: 'auto',
      });

      dismiss();
    });

    it('covers the text when given an anchor', () => {
      stubPillBox();
      const dismiss = showPending(document, { top: 300, left: 100, width: 200, height: 20 });

      // The 120 x 40 pill is centred on the anchor's centre (200, 310).
      expect(within(shadowRoot()).getByText('Checking…')).toHaveStyle({
        left: '140px',
        top: '290px',
      });

      dismiss();
    });

    it('keeps the corner pill for an anchor without area', () => {
      const dismiss = showPending(document, { top: 0, left: 0, width: 0, height: 0 });

      expect(within(shadowRoot()).getByText('Checking…')).not.toHaveAttribute('style');

      dismiss();
    });

    it('stays on screen when the mouse is at the viewport edge', () => {
      stubPillBox();
      const dismiss = showPending(document, {
        x: window.innerWidth + 500,
        y: window.innerHeight + 500,
      });

      // The 120 x 40 pill keeps an 8px margin to the right and bottom edges.
      expect(within(shadowRoot()).getByText('Checking…')).toHaveStyle({
        left: `${String(window.innerWidth - 128)}px`,
        top: `${String(window.innerHeight - 48)}px`,
      });

      dismiss();
    });
  });

  describe(showApproval, () => {
    it('shows only a checkmark centred over the anchor, then removes itself', () => {
      vi.useFakeTimers();
      showApproval(document, { top: 300, left: 100, width: 200, height: 20 }, 1000);
      const view = within(shadowRoot());
      const badge = view.getByText('✓');

      expect(badge).toHaveAttribute('aria-hidden', 'true');
      expect(badge).toHaveStyle({ top: '296px' });
      expect(view.queryByRole('dialog')).not.toBeInTheDocument();

      vi.advanceTimersByTime(1000);

      expect(hosts()).toHaveLength(0);
    });

    it('treats a real DOMRect as an anchor, not a mouse point', () => {
      vi.useFakeTimers();
      showApproval(document, new DOMRect(100, 300, 200, 20));

      expect(within(shadowRoot()).getByText('✓')).toHaveStyle({ top: '296px', left: '200px' });
    });

    it('appears where the pending pill was when given a mouse point', () => {
      vi.useFakeTimers();
      showApproval(document, { x: 100, y: 200 });

      expect(within(shadowRoot()).getByText('✓')).toHaveStyle({ top: '216px', left: '126px' });
    });

    it('falls back to the viewport centre without a usable anchor', () => {
      vi.useFakeTimers();
      showApproval(document, null);

      expect(within(shadowRoot()).getByText('✓')).toHaveStyle({
        top: `${String(window.innerHeight / 2)}px`,
      });

      showApproval(document, { top: 0, left: 0, width: 0, height: 0 });

      expect(hosts()).toHaveLength(2);
    });

    it('keeps the badge on screen when the anchor is above the viewport', () => {
      vi.useFakeTimers();
      showApproval(document, { top: -500, left: -500, width: 10, height: 10 });
      const badge = within(shadowRoot()).getByText('✓');

      expect(badge).toHaveStyle({ top: '8px' });
      expect(pixels(getComputedStyle(badge).left)).toBeGreaterThan(0);
    });
  });

  describe('announcements', () => {
    afterEach(() => {
      unstubAriaNotify();
    });

    it('go through ariaNotify where the browser has it', () => {
      vi.useFakeTimers();
      const notify = stubAriaNotify();
      showPending(document)();
      showToast(document, 'Copied');
      showApproval(document, null);

      expect(notify.mock.calls).toStrictEqual([['Checking…'], ['Copied'], ['Text is correct']]);

      vi.advanceTimersByTime(100);

      expect(within(shadowRoot()).queryByRole('status')).not.toBeInTheDocument();
    });

    it('fall back to a live region that exists before its text', () => {
      vi.useFakeTimers();
      showToast(document, 'Copied', 1000);
      const region = within(shadowRoot()).getByRole('status');

      expect(region).toBeEmptyDOMElement();

      vi.advanceTimersByTime(100);

      expect(region).toHaveTextContent('Copied');
    });
  });
});
