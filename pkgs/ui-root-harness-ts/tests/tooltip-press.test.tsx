import { expect, test } from 'bun:test';
import { Tooltip } from '@pkgs/ui-root-client-ts/tooltip';
import { fireEvent, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { renderUi } from './render';

test('keyboard focus and Escape reuse the same accessible tooltip', async () => {
  const user = userEvent.setup();
  const mounted = renderUi(() => (
    <Tooltip label="View players">
      <button type="button">People</button>
    </Tooltip>
  ));
  try {
    const button = mounted.getByRole('button', { name: 'People' });
    const anchor = mounted.getByRole('group', { name: 'View players' });
    const label = screen.getByRole('tooltip', { hidden: true });
    expect(anchor.getAttribute('aria-describedby')).toBe(label.id);
    await user.tab();
    expect(document.activeElement).toBe(button);
    expect(label.getAttribute('aria-hidden')).toBeNull();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(label.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('tooltip', { hidden: true })).toBe(label);
  } finally {
    mounted.unmount();
  }
});

test('a hovered tooltip leaves Escape available to a different focused control', () => {
  const mounted = renderUi(() => (
    <>
      <input aria-label="Filter" />
      <Tooltip label="View players">
        <button type="button">People</button>
      </Tooltip>
    </>
  ));
  try {
    const input = mounted.getByRole('textbox');
    const anchor = mounted.getByRole('group', { name: 'View players' });
    const label = screen.getByRole('tooltip', { hidden: true });
    let key = '';
    input.addEventListener('keydown', (event) => {
      key = event.key;
    });
    input.focus();
    fireEvent.mouseEnter(anchor);
    expect(label.getAttribute('aria-hidden')).toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(key).toBe('Escape');
    expect(label.getAttribute('aria-hidden')).toBe('true');
  } finally {
    mounted.unmount();
  }
});

test('pressing a tooltip trigger hides its label so the opened control is not covered', () => {
  const mounted = renderUi(() => (
    <Tooltip placement="bottom-end" label="Move or remove">
      <button type="button">More</button>
    </Tooltip>
  ));
  try {
    const anchor = mounted.getByRole('button', { name: 'More' }).parentElement;
    if (!anchor) throw new Error('Tooltip anchor missing');
    const label = screen.getByRole('tooltip', { hidden: true });
    fireEvent.mouseEnter(anchor);
    expect(label.getAttribute('aria-hidden')).toBeNull();
    fireEvent.pointerDown(anchor);
    expect(label.getAttribute('aria-hidden')).toBe('true');
  } finally {
    mounted.unmount();
  }
});
