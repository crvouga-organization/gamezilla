import { expect, test } from 'bun:test';
import { Tooltip } from '@platform/ui-client/tooltip';
import { fireEvent, screen } from '@solidjs/testing-library';
import { renderUi } from './render';

function openShuffleHint(button: { readonly x: number; readonly y: number }) {
  const mounted = renderUi(() => (
    <Tooltip label="Shuffle rack">
      <button type="button">Shuffle</button>
    </Tooltip>
  ));
  const anchor = mounted.getByRole('button', {
    name: 'Shuffle',
  }).parentElement;
  const layer = screen
    .getByRole('tooltip', { hidden: true })
    .closest<HTMLElement>('[data-component="FloatingTooltip"]');
  if (!anchor || !layer) throw new Error('Tooltip host missing');
  anchor.getBoundingClientRect = () =>
    DOMRect.fromRect({ ...button, width: 44, height: 44 });
  layer.getBoundingClientRect = () =>
    DOMRect.fromRect({ width: 94, height: 30 });
  fireEvent.mouseEnter(anchor);
  return { layer, close: () => mounted.unmount() };
}

// regression: floating-tooltip-shifts-layout-on-open
test('opening a tooltip carries it to its button without moving its layout box', () => {
  const { layer, close } = openShuffleHint({ x: 68, y: 400 });
  expect(layer.style.getPropertyValue('translate')).toBe('43px 454px');
  expect(layer.getAttribute('data-side')).toBe('bottom');
  expect(layer.style.getPropertyValue('--tip-x')).toBe('47px');
  expect([layer.style.left, layer.style.top]).toEqual(['', '']);
  close();
});

// regression: tooltip-cut-off-at-screen-edge
test('a hint beside the screen’s edge slides inside it and still points at its button', () => {
  const back = openShuffleHint({ x: 0, y: 400 });
  expect(back.layer.style.getPropertyValue('translate')).toBe('8px 454px');
  expect(back.layer.style.getPropertyValue('--tip-x')).toBe('14px');
  back.close();
  const last = openShuffleHint({ x: window.innerWidth - 44, y: 400 });
  expect(last.layer.style.getPropertyValue('translate')).toBe(
    `${window.innerWidth - 94 - 8}px 454px`
  );
  expect(last.layer.style.getPropertyValue('--tip-x')).toBe('80px');
  last.close();
});
