import { expect, test } from 'bun:test';
import { Tooltip } from '@platform/ui-client/tooltip';
import { fireEvent, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

test('a callout leaves on time even when its owner is read again meanwhile', () => {
  const callout = { text: 'Jordan joined' };
  const [owner, setOwner] = createSignal({ callout });
  const mounted = renderUi(() => (
    <Tooltip label="View players" callout={owner().callout}>
      <button type="button">People</button>
    </Tooltip>
  ));
  try {
    flush();
    const label = screen.getByRole('tooltip', { hidden: true });
    expect(label.textContent).toBe('Jordan joined');
    mounted.clock.advance(2000);
    setOwner({ callout });
    flush();
    mounted.clock.advance(2000);
    flush();
    expect(label.getAttribute('aria-hidden')).toBe('true');
  } finally {
    mounted.unmount();
  }
});

test('a new callout with the same text gets its own display time', () => {
  const [callout, setCallout] = createSignal({ text: 'Jordan joined' });
  const mounted = renderUi(() => (
    <Tooltip label="View players" callout={callout()}>
      <button type="button">People</button>
    </Tooltip>
  ));
  try {
    flush();
    const label = screen.getByRole('tooltip', { hidden: true });
    mounted.clock.advance(2000);
    setCallout({ text: 'Jordan joined' });
    flush();
    mounted.clock.advance(2000);
    flush();
    expect(label.textContent).toBe('Jordan joined');
    expect(label.getAttribute('aria-hidden')).toBeNull();
    mounted.clock.advance(1600);
    flush();
    expect(label.getAttribute('aria-hidden')).toBe('true');
  } finally {
    mounted.unmount();
  }
});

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
