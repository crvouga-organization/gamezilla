import { describe, expect, test } from 'bun:test';
import {
  completePullRefresh,
  DEFAULT_PULL_MAX_PX,
  DEFAULT_PULL_RESTING_PX,
  DEFAULT_PULL_THRESHOLD_PX,
  dampedPullDistance,
  finishPullSettle,
  isDownwardPullDelta,
  movePull,
  pullOffsetPx,
  pullProgress,
  pullTransformCss,
  releasePull,
  startPull,
} from '@pkgs/ui-root-shared-ts/pull-to-refresh';

describe('pull-to-refresh state machine', () => {
  test('ignores micro-movements below slop and engages cleanly on downward drag', () => {
    let state = startPull({ x: 100, y: 100 });
    state = movePull(state, { x: 101, y: 105 });
    expect(state.phase).toBe('pending');

    state = movePull(state, { x: 101, y: 112 });
    expect(state.phase).toBe('pulling');
    if (state.phase === 'pulling') {
      expect(state.rawDelta).toBe(4);
      expect(state.distance).toBeGreaterThan(0);
      expect(state.armed).toBe(false);
    }
  });

  test('rejects upward drags, horizontal swipes, and blocked scroll positions', () => {
    const start = startPull({ x: 100, y: 200 });

    expect(movePull(start, { x: 100, y: 180 }).phase).toBe('rejected');
    expect(movePull(start, { x: 130, y: 205 }).phase).toBe('rejected');
    expect(movePull(start, { x: 115, y: 215 }).phase).toBe('rejected');
    expect(
      movePull(start, { x: 100, y: 230 }, undefined, () => false).phase
    ).toBe('rejected');
  });

  test('arms once damped distance reaches threshold and triggers refresh on release', () => {
    let state = startPull({ x: 100, y: 100 });
    state = movePull(state, { x: 100, y: 120 });
    expect(state.phase).toBe('pulling');
    if (state.phase === 'pulling') expect(state.armed).toBe(false);

    state = movePull(state, { x: 100, y: 260 });
    expect(state.phase).toBe('pulling');
    if (state.phase === 'pulling') {
      expect(state.distance).toBeGreaterThanOrEqual(DEFAULT_PULL_THRESHOLD_PX);
      expect(state.progress).toBe(1);
      expect(state.armed).toBe(true);
    }

    const released = releasePull(state, true);
    expect(released.trigger).toBe(true);
    expect(released.next).toEqual({
      phase: 'refreshing',
      distance: DEFAULT_PULL_RESTING_PX,
    });

    const settled = completePullRefresh(released.next);
    expect(settled.phase).toBe('settling');
    expect(pullOffsetPx(settled)).toBe(0);

    const idle = finishPullSettle(settled);
    expect(idle.phase).toBe('idle');
  });

  test('disarms if dragged back up before releasing, and cancels cleanly without triggering', () => {
    let state = startPull({ x: 100, y: 100 });
    state = movePull(state, { x: 100, y: 260 });
    expect(state.phase === 'pulling' && state.armed).toBe(true);

    // Cancelled while armed never triggers refresh.
    const cancelled = releasePull(state, false);
    expect(cancelled.trigger).toBe(false);
    expect(cancelled.next.phase).toBe('settling');

    // Dragging back above anchor clamps distance to 0 and disarms.
    state = movePull(state, { x: 100, y: 90 });
    expect(state.phase).toBe('pulling');
    if (state.phase === 'pulling') {
      expect(state.distance).toBe(0);
      expect(state.armed).toBe(false);
    }
    const releasedAtZero = releasePull(state, true);
    expect(releasedAtZero.trigger).toBe(false);
    expect(releasedAtZero.next.phase).toBe('idle');
  });
});

describe('pull-to-refresh rubber-band physics and helpers', () => {
  test('damped distance is monotonic and bounded below maxPullPx', () => {
    expect(dampedPullDistance(0)).toBe(0);
    expect(dampedPullDistance(-20)).toBe(0);
    const d1 = dampedPullDistance(40);
    const d2 = dampedPullDistance(120);
    const d3 = dampedPullDistance(1000);
    expect(d1).toBeGreaterThan(0);
    expect(d2).toBeGreaterThan(d1);
    expect(d3).toBeGreaterThan(d2);
    expect(d3).toBeLessThan(DEFAULT_PULL_MAX_PX);
  });

  test('pullProgress clamps to [0, 1] and pullTransformCss omits zero offsets', () => {
    expect(pullProgress(0)).toBe(0);
    expect(pullProgress(DEFAULT_PULL_THRESHOLD_PX / 2)).toBeCloseTo(0.5);
    expect(pullProgress(DEFAULT_PULL_THRESHOLD_PX * 3)).toBe(1);
    expect(pullTransformCss(0)).toBeUndefined();
    expect(pullTransformCss(-5)).toBeUndefined();
    expect(pullTransformCss(32.126)).toBe('translate3d(0px, 32.13px, 0)');
  });

  test('isDownwardPullDelta distinguishes pending, downward pull, and rejection', () => {
    expect(isDownwardPullDelta(2, 5)).toBe('pending');
    expect(isDownwardPullDelta(3, 12)).toBe('pull');
    expect(isDownwardPullDelta(12, 12)).toBe('reject');
    expect(isDownwardPullDelta(0, -12)).toBe('reject');
  });
});
