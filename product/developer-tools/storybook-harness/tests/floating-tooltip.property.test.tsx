import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { Tooltip, type TooltipPlacement } from '@platform/ui-client/tooltip';
import { fireEvent, screen } from '@solidjs/testing-library';
import fc from 'fast-check';
import { renderUi } from './render';

const PLACEMENTS: readonly TooltipPlacement[] = [
  'left',
  'top-start',
  'bottom',
  'bottom-end',
];

function checkTooltip(input: {
  x: number;
  y: number;
  placement: TooltipPlacement;
}) {
  const { x, y, placement } = input;
  const mounted = renderUi(() => (
    <Tooltip placement={placement} label="Attach">
      <button type="button">Attach</button>
    </Tooltip>
  ));
  try {
    const button = mounted.getByRole('button', { name: 'Attach' });
    const anchor = button.parentElement;
    const layer = screen
      .getByRole('tooltip', { hidden: true })
      .closest<HTMLElement>('[data-component="FloatingTooltip"]');
    if (!anchor || !layer) throw new Error('Tooltip host missing');
    anchor.getBoundingClientRect = () =>
      DOMRect.fromRect({ x, y, width: 44, height: 44 });
    layer.getBoundingClientRect = () =>
      DOMRect.fromRect({ width: 160, height: 30 });
    fireEvent.mouseEnter(anchor);
    const [left = Number.NaN, top = Number.NaN] = layer.style
      .getPropertyValue('translate')
      .split(' ')
      .map((part) => Number.parseFloat(part));
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 160).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(top + 30).toBeLessThanOrEqual(window.innerHeight - 8);
  } finally {
    mounted.unmount();
  }
}

test('tooltip labels stay within the viewport', () => {
  assertProperty(
    'floating-tooltip',
    fc.property(
      fc.integer({ min: 0, max: 1100 }),
      fc.integer({ min: 0, max: 800 }),
      fc.constantFrom<TooltipPlacement>(...PLACEMENTS),
      (x, y, placement) => {
        checkTooltip({ x, y, placement });
      }
    )
  );
});
