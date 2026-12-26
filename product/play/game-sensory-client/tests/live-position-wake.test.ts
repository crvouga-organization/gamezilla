import { expect, test } from 'bun:test';
import { type LivePosition, observeLivePosition } from '../src/live-position';

type Draw = (at: number) => void;

function harness(
  sample: () => LivePosition,
  options: {
    readonly timers?: {
      setTimeout: (fn: () => void, ms: number) => unknown;
      clearTimeout: (handle: unknown) => void;
    };
    readonly wakeAfterMs?: () => number;
  } = {}
) {
  let draw: Draw = () => {};
  let signal: () => void = () => {};
  let visible = true;
  let requests = 0;
  let cancels = 0;
  const seen: LivePosition[] = [];
  const stop = observeLivePosition({
    frames: {
      request: (callback) => {
        requests++;
        draw = callback;
        return requests;
      },
      cancel: () => {
        cancels++;
      },
    },
    visibility: {
      isVisible: () => visible,
      subscribe: (listener) => {
        signal = listener;
        return () => {};
      },
    },
    ...options,
    playing: (next) => !next.paused && !next.stale,
    sample,
    changed: (next) => {
      seen.push(next);
    },
    release: () => {},
    refresh: () => {},
  });
  return {
    stop,
    wake: stop.wake,
    seen,
    draw: (at: number) => draw(at),
    setVisible: (next: boolean) => {
      visible = next;
      signal();
    },
    requests: () => requests,
    cancels: () => cancels,
  };
}

test('a paused sample stops rescheduling frames until woken', () => {
  let paused = true;
  const court = harness(() => ({ position: 'a', paused, stale: false }));
  expect(court.requests()).toBe(0);
  court.wake();
  expect(court.requests()).toBe(1);
  court.draw(16);
  expect(court.requests()).toBe(1);
  paused = false;
  court.wake();
  expect(court.requests()).toBe(2);
  court.draw(32);
  expect(court.requests()).toBe(3);
  court.draw(48);
  expect(court.requests()).toBe(4);
  court.stop();
  expect(court.requests()).toBe(4);
});

test('a stale sample stops rescheduling frames and wake is coalesced', () => {
  let stale = true;
  const court = harness(() => ({ position: null, paused: false, stale }));
  expect(court.requests()).toBe(0);
  court.wake();
  expect(court.requests()).toBe(1);
  court.wake();
  expect(court.requests()).toBe(1);
  court.draw(16);
  expect(court.requests()).toBe(1);
  stale = false;
  court.wake();
  expect(court.requests()).toBe(2);
  court.draw(32);
  expect(court.requests()).toBe(3);
  court.stop();
});

test('visibility hides stop frames and foreground wakes once', () => {
  const court = harness(() => ({
    position: 'a',
    paused: false,
    stale: false,
  }));
  expect(court.requests()).toBe(1);
  court.setVisible(false);
  expect(court.cancels()).toBe(1);
  court.wake();
  expect(court.requests()).toBe(1);
  court.setVisible(true);
  expect(court.requests()).toBe(2);
  court.draw(16);
  expect(court.requests()).toBe(3);
  court.stop();
});

test('a stopped court arms one bounded health timer only while health is needed', () => {
  let needsHealth = true;
  const pending: { fn: () => void; ms: number }[] = [];
  let cleared = 0;
  const timers = {
    setTimeout: (fn: () => void, ms: number) => {
      pending.push({ fn, ms });
      return pending.length;
    },
    clearTimeout: () => {
      cleared++;
    },
  };
  const court = harness(() => ({ position: 'a', paused: true, stale: false }), {
    timers,
    wakeAfterMs: () => (needsHealth ? 250 : Infinity),
  });
  expect(pending.map(({ ms }) => ms)).toEqual([250]);
  pending[0]?.fn();
  expect(court.requests()).toBe(1);
  court.draw(16);
  expect(pending).toHaveLength(2);
  needsHealth = false;
  pending[1]?.fn();
  expect(court.requests()).toBe(2);
  court.draw(32);
  expect(pending).toHaveLength(2);
  court.stop();
  expect(cleared).toBe(0);
});

test('stopping clears a pending health timer', () => {
  const pending: { fn: () => void; ms: number }[] = [];
  let cleared = 0;
  const court = harness(() => ({ position: 'a', paused: true, stale: false }), {
    wakeAfterMs: () => 500,
    timers: {
      setTimeout: (fn, ms) => {
        pending.push({ fn, ms });
        return pending.length;
      },
      clearTimeout: () => {
        cleared++;
      },
    },
  });
  expect(pending).toHaveLength(1);
  court.stop();
  expect(cleared).toBe(1);
  court.wake();
  expect(court.requests()).toBe(0);
});
