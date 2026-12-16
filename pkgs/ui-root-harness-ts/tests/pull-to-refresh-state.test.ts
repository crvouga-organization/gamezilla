import { describe, expect, test } from 'bun:test';
import {
  advancePullSettle,
  cancelPull,
  commitPull,
  dampedPullDistance,
  isDownwardPullDelta,
  movePull,
  PULL_DEFAULTS,
  pullProgress,
  pullTransformCss,
  startPull,
} from '@pkgs/ui-root-client-ts/pull-to-refresh-state';

describe('pull-to-refresh engagement', () => {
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
});

describe('pull-to-refresh arming and settling', () => {
  test('arms once damped distance reaches threshold and triggers refresh on commit', () => {
    let state = startPull({ x: 100, y: 100 });
    state = movePull(state, { x: 100, y: 120 });
    expect(state.phase === 'pulling' && !state.armed).toBe(true);

    state = movePull(state, { x: 100, y: 260 });
    expect(state.phase).toBe('pulling');
    if (state.phase === 'pulling') {
      expect(state.distance).toBeGreaterThanOrEqual(PULL_DEFAULTS.thresholdPx);
      expect(state.progress).toBe(1);
      expect(state.armed).toBe(true);
    }

    const committed = commitPull(state);
    expect(committed.trigger).toBe(true);
    expect(committed.next).toEqual({
      phase: 'refreshing',
      distance: PULL_DEFAULTS.restingPx,
    });

    const settling = advancePullSettle(committed.next);
    expect(settling.phase).toBe('settling');

    const idle = advancePullSettle(settling);
    expect(idle.phase).toBe('idle');
  });

  test('disarms when dragged back up and cancels without triggering', () => {
    let state = startPull({ x: 100, y: 100 });
    state = movePull(state, { x: 100, y: 260 });
    expect(state.phase === 'pulling' && state.armed).toBe(true);

    expect(cancelPull(state).phase).toBe('settling');

    state = movePull(state, { x: 100, y: 90 });
    expect(state.phase).toBe('pulling');
    if (state.phase === 'pulling') {
      expect(state.distance).toBe(0);
      expect(state.armed).toBe(false);
    }
    const releasedAtZero = commitPull(state);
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
    expect(d3).toBeLessThan(PULL_DEFAULTS.maxPullPx);
  });

  test('pullProgress clamps to [0, 1] and pullTransformCss omits zero offsets', () => {
    expect(pullProgress(0)).toBe(0);
    expect(pullProgress(PULL_DEFAULTS.thresholdPx / 2)).toBeCloseTo(0.5);
    expect(pullProgress(PULL_DEFAULTS.thresholdPx * 3)).toBe(1);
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
