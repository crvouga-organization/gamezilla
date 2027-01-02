import { describe, expect, mock, test } from 'bun:test';
import { swipeBackdropOpacity } from '@platform/ui-shared/escape-dismiss-stack';
import {
  moveSwipe,
  shouldDismissSwipe,
  startSwipe,
  swipeDirectionFromDelta,
  swipeProgress,
  swipeTransformCss,
} from '@platform/ui-shared/swipe-gesture';
import {
  swipeDismissDurationMs,
  swipeRubberBandOffset,
} from '@platform/ui-shared/swipe-physics';

const DOWN_CONFIG = { directions: ['down'] as const };
const RIGHT_CONFIG = { directions: ['right'] as const };
const SPAN_300 = { spanPx: () => 300 };

describe('swipe-dismiss state machine', () => {
  test('ignores micro-movements below slop and locks once slop is crossed', () => {
    let state = startSwipe({ x: 100, y: 200, timeMs: 0 });
    state = moveSwipe(
      state,
      { x: 100, y: 205, timeMs: 10 },
      DOWN_CONFIG,
      SPAN_300
    );
    expect(state.phase).toBe('pending');

    state = moveSwipe(
      state,
      { x: 100, y: 212, timeMs: 20 },
      DOWN_CONFIG,
      SPAN_300
    );
    expect(state.phase).toBe('dragging');
    if (state.phase === 'dragging') {
      expect(state.direction).toBe('down');
      expect(state.offset).toBe(4);
    }
  });

  test('rejects gestures moving in a disallowed direction or when scroll cannot engage', () => {
    const start = startSwipe({ x: 100, y: 200, timeMs: 0 });
    const canEngage = mock(() => false);
    const horizontal = moveSwipe(
      start,
      { x: 130, y: 202, timeMs: 16 },
      DOWN_CONFIG,
      { ...SPAN_300, canEngage }
    );
    expect(horizontal.phase).toBe('rejected');
    expect(canEngage).not.toHaveBeenCalled();

    const blockedByScroll = moveSwipe(
      start,
      { x: 100, y: 220, timeMs: 16 },
      DOWN_CONFIG,
      { ...SPAN_300, canEngage }
    );
    expect(blockedByScroll.phase).toBe('rejected');
    expect(canEngage).toHaveBeenCalledTimes(1);
  });
});

describe('swipe-dismiss thresholds and transforms', () => {
  test('dismisses when dragged past distance threshold and clamps reverse motion to 0', () => {
    let state = startSwipe({ x: 100, y: 200, timeMs: 0 });
    state = moveSwipe(
      state,
      { x: 100, y: 210, timeMs: 16 },
      DOWN_CONFIG,
      SPAN_300
    );
    state = moveSwipe(
      state,
      { x: 100, y: 180, timeMs: 32 },
      DOWN_CONFIG,
      SPAN_300
    );
    expect(state.phase).toBe('dragging');
    if (state.phase === 'dragging') expect(state.offset).toBe(0);

    state = moveSwipe(
      state,
      { x: 100, y: 310, timeMs: 250 },
      DOWN_CONFIG,
      SPAN_300
    );
    expect(shouldDismissSwipe(state, DOWN_CONFIG)).toBe(true);
  });

  test('dismisses on a fast flick even below the distance threshold', () => {
    let state = startSwipe({ x: 50, y: 100, timeMs: 0 });
    state = moveSwipe(
      state,
      { x: 60, y: 100, timeMs: 10 },
      RIGHT_CONFIG,
      SPAN_300
    );
    state = moveSwipe(
      state,
      { x: 95, y: 100, timeMs: 40 },
      RIGHT_CONFIG,
      SPAN_300
    );
    expect(state.phase).toBe('dragging');
    if (state.phase === 'dragging') {
      expect(state.offset).toBe(37);
      expect(state.velocity).toBeGreaterThan(0.45);
    }
    expect(shouldDismissSwipe(state, RIGHT_CONFIG)).toBe(true);
  });

  test('computes directional transforms, progress, and backdrop opacity', () => {
    expect(swipeDirectionFromDelta(2, 3)).toBeNull();
    expect(swipeDirectionFromDelta(0, -12)).toBe('up');
    expect(swipeDirectionFromDelta(-14, 2)).toBe('left');
    expect(swipeTransformCss('down', 48)).toBe('translate3d(0px, 48px, 0)');
    expect(swipeTransformCss('up', 48)).toBe('translate3d(0px, -48px, 0)');
    expect(swipeTransformCss('right', 48)).toBe('translate3d(48px, 0px, 0)');
    expect(swipeTransformCss('left', 48)).toBe('translate3d(-48px, 0px, 0)');
    expect(swipeProgress(150, 300)).toBe(0.5);
    expect(swipeBackdropOpacity(0)).toBe(1);
    expect(swipeBackdropOpacity(1)).toBeCloseTo(0.15);
  });
});

describe('swipe-dismiss rubber-band and velocity duration', () => {
  test('applies damped rubber-band travel on reverse drag only when configured', () => {
    expect(swipeRubberBandOffset(0, 24)).toBe(0);
    expect(swipeRubberBandOffset(10, 24)).toBe(10);
    expect(swipeRubberBandOffset(-50, 0)).toBe(0);
    const small = swipeRubberBandOffset(-24, 24);
    const large = swipeRubberBandOffset(-240, 24);
    expect(small).toBeLessThan(0);
    expect(large).toBeLessThan(small);
    expect(large).toBeGreaterThan(-24);

    const rubberConfig = { directions: ['down'] as const, rubberBandPx: 24 };
    let state = startSwipe({ x: 100, y: 200, timeMs: 0 });
    state = moveSwipe(
      state,
      { x: 100, y: 212, timeMs: 16 },
      rubberConfig,
      SPAN_300
    );
    state = moveSwipe(
      state,
      { x: 100, y: 140, timeMs: 32 },
      rubberConfig,
      SPAN_300
    );
    expect(state.phase).toBe('dragging');
    if (state.phase === 'dragging') {
      expect(state.offset).toBeLessThan(0);
      expect(state.offset).toBeGreaterThan(-24);
      expect(swipeTransformCss('down', state.offset)).toContain('-');
    }

    const fromRestUp = moveSwipe(
      startSwipe({ x: 100, y: 200, timeMs: 0 }),
      { x: 100, y: 160, timeMs: 16 },
      rubberConfig,
      SPAN_300
    );
    expect(fromRestUp.phase).toBe('dragging');
    if (fromRestUp.phase === 'dragging') {
      expect(fromRestUp.direction).toBe('down');
      expect(fromRestUp.offset).toBeLessThan(0);
      expect(fromRestUp.offset).toBeGreaterThan(-24);
    }
  });

  test('clamps velocity-aware dismiss completion duration to native bounds', () => {
    expect(swipeDismissDurationMs(100, 300, 3.0)).toBe(120);
    expect(swipeDismissDurationMs(100, 300, 0.1)).toBe(240);
    const mid = swipeDismissDurationMs(150, 300, 0.9);
    expect(mid).toBeGreaterThanOrEqual(120);
    expect(mid).toBeLessThanOrEqual(240);
  });
});
