import { expect, test } from 'bun:test';
import { Tooltip } from '@platform/ui-client/tooltip';
import { fireEvent, screen } from '@solidjs/testing-library';
import { renderUi } from './render';
import { placeTooltip } from './tooltip-place';

const nextFrame = (view: Window) =>
  new Promise((resolve) => view.requestAnimationFrame(resolve));

// regression: floating-tooltip-shifts-layout-on-open
test('opening a floating tooltip carries it to its button without moving its layout box', () => {
  using tip = placeTooltip({
    control: { x: 68, y: 400, width: 44, height: 44 },
    bubble: { width: 94, height: 30 },
  });
  expect(tip.layer.style.getPropertyValue('translate')).toBe('43px 454px');
  expect(tip.layer.getAttribute('data-side')).toBe('bottom');
  expect(tip.layer.style.getPropertyValue('--tip-x')).toBe('47px');
  expect([tip.layer.style.left, tip.layer.style.top]).toEqual(['', '']);
});

test('a tooltip lines up with the edge of its control that its placement names', () => {
  const control = { x: 300, y: 400, width: 44, height: 44 };
  const bubble = { width: 160, height: 30 };
  using start = placeTooltip({ control, bubble, placement: 'bottom-start' });
  expect([start.left, start.top]).toEqual([300, 454]);
  using end = placeTooltip({ control, bubble, placement: 'top-end' });
  expect([end.left, end.top]).toEqual([184, 360]);
});

// regression: tooltip-cut-off-by-its-panel
test('no scroll area, header or dialog around a control holds its tooltip', () => {
  const mounted = renderUi(() => (
    <div data-testid="panel" style={{ overflow: 'hidden' }}>
      <Tooltip label="How it works">
        <button type="button">?</button>
      </Tooltip>
    </div>
  ));
  const bubble = screen.getByRole('tooltip', { hidden: true });
  expect(mounted.getByTestId('panel').contains(bubble)).toBe(false);
  expect(mounted.getByRole('group', { name: 'How it works' })).toHaveAttribute(
    'aria-describedby',
    bubble.id
  );
  mounted.unmount();
  expect(bubble.isConnected).toBe(false);
});

test('a tooltip follows its control when a moving panel comes to rest', async () => {
  const at = { x: 68, y: 400, width: 44, height: 44 };
  using tip = placeTooltip({ control: at, bubble: { width: 94, height: 30 } });
  expect(tip.left).toBe(43);
  at.x = 168;
  fireEvent.transitionEnd(document.body);
  await nextFrame(window);
  await nextFrame(window);
  expect(tip.layer.style.getPropertyValue('translate')).toBe('143px 454px');
});
