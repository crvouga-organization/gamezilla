import { describe, expect, test } from 'bun:test';

import { createHarnessClock } from '@platform/clock-shared/harness-clock';

describe('createHarnessClock', () => {
  test('clock advance fires setTimeout', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let hit = 0;
    timers.setTimeout(() => {
      hit += 1;
    }, 100);
    expect(hit).toBe(0);
    clock.advance(99);
    expect(hit).toBe(0);
    clock.advance(1);
    expect(hit).toBe(1);
  });

  test('clock reset rewinds and drops pending timers', () => {
    const { clock, timers } = createHarnessClock({ startMs: 100 });
    let hit = 0;
    timers.setTimeout(() => {
      hit += 1;
    }, 50);
    clock.reset(20);
    expect(clock.now()).toBe(20);
    clock.advance(100);
    expect(hit).toBe(0);
  });

  test('nextDueAt returns soonest pending timer', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    expect(clock.nextDueAt()).toBeNull();
    timers.setTimeout(() => undefined, 200);
    timers.setTimeout(() => undefined, 50);
    expect(clock.nextDueAt()).toBe(50);
    clock.advance(50);
    expect(clock.nextDueAt()).toBe(200);
  });
});

describe('createHarnessClock scheduling', () => {
  test('interval fires once per period', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let fires = 0;
    timers.setInterval(() => {
      fires += 1;
    }, 10);
    clock.advance(100);
    expect(fires).toBe(10);
    expect(clock.nextDueAt()).toBe(110);
  });

  test('one-shots fire in due order', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    const seen: number[] = [];
    timers.setTimeout(() => seen.push(20), 20);
    timers.setTimeout(() => seen.push(10), 10);
    clock.advance(30);
    expect(seen).toEqual([10, 20]);
    expect(clock.now()).toBe(30);
  });

  test('timers scheduled from a callback fire within the same advance when due', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let fires = 0;
    function inner() {
      fires += 1;
    }
    function outer() {
      fires += 1;
      timers.setTimeout(inner, 0);
    }
    timers.setTimeout(outer, 10);
    clock.advance(30);
    expect(fires).toBe(2);
  });

  test('set refuses a non-finite delay instead of losing the timer', () => {
    const { timers } = createHarnessClock({ startMs: 0 });
    function noop() {
      return undefined;
    }
    expect(() => timers.setTimeout(noop, Number.NaN)).toThrow();
    expect(() => timers.setTimeout(noop, Number.POSITIVE_INFINITY)).toThrow();
    expect(() => timers.setInterval(noop, Number.NaN)).toThrow();
  });
});

describe('createHarnessClock bounds', () => {
  test('set advances to the target and fires timers due by then', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let hit = 0;
    timers.setTimeout(() => {
      hit += 1;
    }, 100);
    clock.set(99);
    expect(hit).toBe(0);
    clock.set(100);
    expect(hit).toBe(1);
    expect(clock.now()).toBe(100);
    expect(() => clock.set(99)).toThrow();
  });

  test('an interval that outruns the flush budget refuses instead of looping forever', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    let fires = 0;
    timers.setInterval(() => {
      fires += 1;
    }, 1);
    expect(() => clock.advance(1_000_001)).toThrow(
      'timers still due after 1000000 callbacks'
    );
    expect(fires).toBe(1_000_000);
  });

  test('pendingOneShotCount ignores intervals', () => {
    const { clock, timers } = createHarnessClock({ startMs: 0 });
    timers.setInterval(() => undefined, 500);
    expect(clock.pendingOneShotCount()).toBe(0);
    timers.setTimeout(() => undefined, 100);
    timers.setTimeout(() => undefined, 200);
    expect(clock.pendingOneShotCount()).toBe(2);
    clock.advance(100);
    expect(clock.pendingOneShotCount()).toBe(1);
  });
});
