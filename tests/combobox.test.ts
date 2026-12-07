import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachCombobox } from '../src/combobox';

const OPTIONS = ['Same as text', 'English', 'German — Deutsch', 'Spanish — Español'];

function mount(id: string): HTMLInputElement {
  document.body.replaceChildren();
  const wrapper = document.createElement('div');
  wrapper.classList.add('combo');
  const field = document.createElement('input');
  field.id = id;
  wrapper.append(field);
  document.body.append(wrapper);
  return field;
}

function visibleLabels(): string[] {
  return screen.queryAllByRole('option').map((item) => item.textContent);
}

function arrow(): HTMLElement {
  return screen.getByRole('button', { name: 'Show all options' });
}

const state = { input: mount('lang') };

describe(attachCombobox, () => {
  beforeEach(() => {
    state.input = mount('lang');
    attachCombobox(state.input, OPTIONS);
  });

  it('cancels mousedown on the arrow and the options so the input keeps focus (Firefox)', async () => {
    const user = userEvent.setup();
    const input = screen.getByRole('combobox');
    await user.click(arrow());
    // Hold the button down: a later click handler could restore focus and hide a regression.
    await user.pointer({ keys: '[MouseLeft>]', target: arrow() });

    expect(input).toHaveFocus();

    await user.pointer('[/MouseLeft]');
    // That click closed the list, so open it again to reach an option.
    await user.click(arrow());
    await user.pointer({
      keys: '[MouseLeft>]',
      target: screen.getByRole('option', { name: 'English' }),
    });

    expect(input).toHaveFocus();
    expect(screen.getByRole('listbox')).toBeVisible();
  });

  it('always renders the arrow button and starts closed', () => {
    expect(arrow()).toBeInTheDocument();
    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows every option from the arrow even when the input already has a value', async () => {
    const user = userEvent.setup();
    await user.type(screen.getByRole('combobox'), 'English{Escape}');
    await user.click(arrow());

    expect(visibleLabels()).toStrictEqual(OPTIONS);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('English');
  });

  it('closes when the arrow is clicked again', async () => {
    const user = userEvent.setup();
    await user.click(arrow());

    expect(screen.getByRole('listbox')).toBeVisible();

    await user.click(arrow());

    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
  });

  it('filters while typing, by English or native name', async () => {
    const user = userEvent.setup();
    const input = screen.getByRole('combobox');
    await user.type(input, 'deu');

    expect(visibleLabels()).toStrictEqual(['German — Deutsch']);

    await user.clear(input);
    await user.type(input, 'espa');

    expect(visibleLabels()).toStrictEqual(['Spanish — Español']);
  });

  it('closes when nothing matches', async () => {
    const user = userEvent.setup();
    await user.type(screen.getByRole('combobox'), 'zzz');

    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
  });

  it('picks with the keyboard', async () => {
    const user = userEvent.setup();
    const input = screen.getByRole('combobox');
    let changed = 0;
    input.addEventListener('change', () => {
      changed += 1;
    });
    await user.click(input);
    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('listbox')).toBeVisible();

    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');

    expect(input).toHaveValue('English');
    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
    expect(changed).toBe(1);
  });

  it('wraps around with the arrow keys', async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('{ArrowDown}{ArrowUp}');

    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Spanish — Español');
  });

  it('picks with a click', async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('{ArrowDown}');
    await user.click(screen.getByRole('option', { name: 'German — Deutsch' }));

    expect(screen.getByRole('combobox')).toHaveValue('German — Deutsch');
    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
  });

  it('closes on Escape and blur, and ignores Enter when closed', async () => {
    const user = userEvent.setup();
    const input = screen.getByRole('combobox');
    await user.click(input);
    await user.keyboard('{ArrowDown}{Escape}');

    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();

    await user.keyboard('{Enter}');

    expect(input).toHaveValue('');

    await user.keyboard('{ArrowDown}');
    await user.tab();

    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
  });

  it('lets Escape through when the list is closed', async () => {
    const user = userEvent.setup();
    const pressed = vi.fn<(event: KeyboardEvent) => void>();
    document.addEventListener('keydown', pressed);
    await user.type(screen.getByRole('combobox'), '{Escape}');
    document.removeEventListener('keydown', pressed);

    expect(pressed).toHaveBeenCalledExactlyOnceWith(expect.any(KeyboardEvent));
    expect(pressed.mock.calls[0]?.[0].defaultPrevented).toBe(false);
  });

  it('ignores a click on the list outside any option', async () => {
    const user = userEvent.setup();
    await user.click(arrow());
    await user.click(screen.getByRole('listbox'));

    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(screen.getByRole('listbox')).toBeVisible();
  });

  it('renders option text as text, not HTML', () => {
    attachCombobox(mount('x'), ['<b>bold</b>']);

    expect(screen.getByRole('option', { name: '<b>bold</b>', hidden: true })).toBeInTheDocument();
    expect(screen.queryByText('bold', { selector: 'b' })).not.toBeInTheDocument();
  });

  it('needs a wrapper', () => {
    expect(() => {
      attachCombobox(document.createElement('input'), []);
    }).toThrow(TypeError);
  });
});
