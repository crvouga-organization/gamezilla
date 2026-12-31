import { expect, test } from 'bun:test';
import {
  bindFrameScheduler,
  createBrowserFramePort,
  createTimerAnimationFramePort,
} from '../src/frame-scheduler';
import { createHarnessClock } from '../src/harness-clock';

test('a browser must support both requesting and cancelling a frame', () => {
  expect(bindFrameScheduler({})).toBeNull();
  expect(bindFrameScheduler({ requestAnimationFrame: () => 1 })).toBeNull();
  expect(
    bindFrameScheduler({ cancelAnimationFrame: () => undefined })
  ).toBeNull();
});

test('frame callbacks and cancellation stay bound to their original browser', () => {
  const host = {
    pending: 0,
    requestAnimationFrame(callback: (time: number) => void) {
      callback(42);
      this.pending = 7;
      return this.pending;
    },
    cancelAnimationFrame(handle: number) {
      if (this.pending === handle) this.pending = 0;
    },
  };
  const { timers, clock } = createHarnessClock();
  const scheduler = createBrowserFramePort({
    view: host,
    timers,
    monotonicNow: clock.now,
  });
  expect(scheduler.synchronizedWithPaint).toBe(true);
  const samples: number[] = [];
  const handle = scheduler.request((time) => samples.push(time));
  expect(samples).toEqual([42]);
  expect(host.pending).toBe(7);
  scheduler.cancel(handle);
  expect(host.pending).toBe(0);
  expect(clock.nextDueAt()).toBeNull();
});

test('the timer fallback cancels only pending frames and samples time at delivery', () => {
  const { clock, timers } = createHarnessClock({ startMs: 100 });
  const frames = createBrowserFramePort({
    view: {},
    timers,
    monotonicNow: clock.now,
  });
  expect(frames.synchronizedWithPaint).toBe(false);
  const samples: number[] = [];
  const first = frames.request(() => samples.push(-1));
  const second = frames.request((time) => samples.push(time));
  frames.cancel(first);
  frames.cancel(first);
  expect(clock.pendingOneShotCount()).toBe(1);
  clock.advance(15);
  expect(samples).toEqual([]);
  clock.advance(1);
  frames.cancel(second);
  expect(samples).toEqual([116]);
  expect(clock.nextDueAt()).toBeNull();
});

test('before-paint listeners detach independently', () => {
  const { clock, timers } = createHarnessClock();
  const frames = createBrowserFramePort({
    view: {},
    timers,
    monotonicNow: clock.now,
  });
  const calls: string[] = [];
  const detach = frames.onBeforePostPaint(() => calls.push('a'));
  const detachOther = frames.onBeforePostPaint(() => calls.push('b'));
  frames.beforePostPaint();
  detach();
  frames.beforePostPaint();
  detachOther();
  frames.beforePostPaint();
  expect(calls).toEqual(['a', 'b', 'b']);
});

test('the timer frame port draws one frame per request at the current time', () => {
  const { clock, timers } = createHarnessClock();
  const port = createTimerAnimationFramePort(clock, timers);
  const drawn: number[] = [];
  port.request((at) => drawn.push(at));
  clock.advance(15);
  expect(drawn).toEqual([]);
  clock.advance(1);
  expect(drawn).toEqual([16]);
});

test('cancelling a timer frame before it fires drops the draw', () => {
  const { clock, timers } = createHarnessClock();
  const port = createTimerAnimationFramePort(clock, timers);
  const drawn: number[] = [];
  const handle = port.request((at) => drawn.push(at));
  port.cancel(handle);
  port.cancel(999);
  clock.advance(100);
  expect(drawn).toEqual([]);
});

test('a browser frame port with a scheduler reports paint synchronization', () => {
  const { timers } = createHarnessClock();
  const drawn: number[] = [];
  const port = createBrowserFramePort({
    view: {
      requestAnimationFrame: (cb) => {
        cb(7);
        return 3;
      },
      cancelAnimationFrame: () => undefined,
    },
    timers,
    monotonicNow: () => 11,
  });
  expect(port.synchronizedWithPaint).toBe(true);
  expect(port.monotonicNow()).toBe(11);
  expect(port.request((at) => drawn.push(at))).toBe(3);
  expect(drawn).toEqual([7]);
});

test('a browser frame port without a scheduler falls back to timers', () => {
  const { clock, timers } = createHarnessClock();
  const port = createBrowserFramePort({
    view: {},
    timers,
    monotonicNow: () => clock.now(),
  });
  expect(port.synchronizedWithPaint).toBe(false);
  const drawn: number[] = [];
  port.request((at) => drawn.push(at));
  clock.advance(16);
  expect(drawn).toEqual([16]);
});

test('before-post-paint listeners run on demand and can unsubscribe', () => {
  const { timers } = createHarnessClock();
  const port = createBrowserFramePort({
    view: {},
    timers,
    monotonicNow: () => 0,
  });
  const seen: string[] = [];
  const off = port.onBeforePostPaint(() => seen.push('paint'));
  port.beforePostPaint();
  off();
  port.beforePostPaint();
  expect(seen).toEqual(['paint']);
});
