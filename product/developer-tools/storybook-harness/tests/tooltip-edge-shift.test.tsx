import { expect, test } from 'bun:test';
import { placeTooltip } from './tooltip-place';

const MARGIN = 8;
const control = { y: 400, width: 44, height: 44 };

// regression: tooltip-cut-off-at-screen-edge
test('a bubble crossing the screen’s edge slides back inside it', () => {
  using atStart = placeTooltip({
    control: { ...control, x: MARGIN },
    bubble: { width: 104, height: 30 },
  });
  expect(atStart.left).toBe(MARGIN);
  using atEnd = placeTooltip({
    control: { ...control, x: window.innerWidth - MARGIN - control.width },
    bubble: { width: 104, height: 30 },
  });
  expect(atEnd.left + 104).toBe(window.innerWidth - MARGIN);
});

test('a bubble that fits stays where its placement put it', () => {
  using tight = placeTooltip({
    control: { ...control, x: MARGIN + 30 },
    bubble: { width: 104, height: 30 },
  });
  expect(tight.left).toBe(MARGIN);
  using free = placeTooltip({
    control: { ...control, x: 400 },
    bubble: { width: 104, height: 30 },
  });
  expect(free.left).toBe(370);
});

test('a bubble wider than the screen keeps its start in view', () => {
  using wide = placeTooltip({
    control: { ...control, x: 100 },
    bubble: { width: window.innerWidth + 10, height: 30 },
  });
  expect(wide.left).toBe(MARGIN);
});
