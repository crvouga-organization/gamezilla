import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { placeTooltip } from './tooltip-place';

function checkTooltip(input: {
  x: number;
  y: number;
  placement: 'top-start' | 'bottom-end';
}) {
  const { x, y, placement } = input;
  using tip = placeTooltip({
    control: { x, y, width: 44, height: 44 },
    bubble: { width: 160, height: 30 },
    placement,
  });
  expect(tip.left).toBeGreaterThanOrEqual(8);
  expect(tip.left + 160).toBeLessThanOrEqual(window.innerWidth - 8);
  expect(tip.top).toBeGreaterThanOrEqual(8);
  expect(tip.top + 30).toBeLessThanOrEqual(window.innerHeight - 8);
}

test('floating tooltip labels stay within the viewport', () => {
  assertProperty(
    'floating-tooltip',
    fc.property(
      fc.integer({ min: 0, max: 1100 }),
      fc.integer({ min: 0, max: 800 }),
      fc.constantFrom('top-start' as const, 'bottom-end' as const),
      (x, y, placement) => {
        checkTooltip({ x, y, placement });
      }
    )
  );
});
