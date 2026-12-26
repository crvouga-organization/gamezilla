import { describe, expect, test } from 'bun:test';
import {
  floatingMenuBounds,
  naturalPanelHeight,
} from '@platform/ui-client/floating-menu-position';

const ANCHOR = { x: 300, y: 450, width: 80, height: 40 };
const VIEWPORT = { width: 414, height: 506 };
const ROWS_HEIGHT = 180;
const PADDING_HEIGHT = 34;
const BORDER = 2;

function boundsFor(menuHeight: number) {
  return floatingMenuBounds({
    anchor: ANCHOR,
    menuHeight,
    menuWidth: 320,
    insets: { top: 0, bottom: 0 },
    viewport: VIEWPORT,
    placement: 'top-end',
  });
}

function renderCapped(maxHeight: number) {
  const offsetHeight = Math.max(
    PADDING_HEIGHT,
    Math.min(ROWS_HEIGHT, maxHeight)
  );
  return {
    offsetHeight,
    clientHeight: offsetHeight - BORDER,
    scrollHeight: ROWS_HEIGHT - BORDER,
  };
}

function settle(measure: (maxHeight: number) => number) {
  let menuHeight = 0;
  for (let pass = 0; pass < 4; pass += 1) {
    menuHeight = measure(boundsFor(menuHeight).maxHeight);
  }
  return boundsFor(menuHeight);
}

// regression: popover-above-anchor-collapses-to-one-row
describe('a popover opened above its anchor', () => {
  test('keeps every row once it has been measured', () => {
    const settled = settle((max) => naturalPanelHeight(renderCapped(max)));
    expect(settled.maxHeight).toBeGreaterThanOrEqual(ROWS_HEIGHT);
    expect(settled.top).toBe(ANCHOR.y - 6 - ROWS_HEIGHT);
  });

  test('measures an unclipped panel as its rendered height', () => {
    expect(
      naturalPanelHeight({
        offsetHeight: ROWS_HEIGHT,
        clientHeight: ROWS_HEIGHT - BORDER,
        scrollHeight: ROWS_HEIGHT - BORDER,
      })
    ).toBe(ROWS_HEIGHT);
  });

  test('would stay one padding tall if only the rendered height counted', () => {
    const settled = settle((max) => renderCapped(max).offsetHeight);
    expect(settled.maxHeight).toBe(PADDING_HEIGHT);
  });
});
