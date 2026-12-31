import { expect, test } from 'bun:test';
import { createBrowserFramePort } from '@platform/clock-shared/frame-scheduler';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

const FRAME_MS = 16;

// regression: frame-cancel-kills-the-timer-with-its-number
test('cancelling a frame never clears an unrelated timer', () => {
  const time = createHarnessClock();
  const cancelledFrames: number[] = [];
  let latest = 0;
  const timers = {
    ...time.timers,
    clearTimeout: (handle: unknown) => {
      throw new Error(`A frame cancel cleared timer ${String(handle)}`);
    },
  };
  const frames = createBrowserFramePort({
    view: {
      requestAnimationFrame: () => {
        latest += 1;
        return latest;
      },
      cancelAnimationFrame: (handle) => void cancelledFrames.push(handle),
    },
    timers,
    monotonicNow: time.clock.now,
  });
  const handle = frames.request(() => undefined);
  frames.cancel(handle);
  expect(cancelledFrames).toEqual([handle]);
});

test('without browser frames, a frame runs on a timer and can be cancelled', () => {
  const time = createHarnessClock();
  const frames = createBrowserFramePort({
    view: {},
    timers: time.timers,
    monotonicNow: time.clock.now,
  });
  const ran: string[] = [];
  expect(frames.synchronizedWithPaint).toBe(false);
  frames.cancel(frames.request(() => void ran.push('cancelled')));
  frames.request(() => void ran.push('kept'));
  time.clock.advance(FRAME_MS);
  expect(ran).toEqual(['kept']);
});

test('a partial animation API uses cancellable timers and reports monotonic frame timestamps', () => {
  const time = createHarnessClock();
  const frames = createBrowserFramePort({
    view: {
      requestAnimationFrame: () => {
        throw new Error('cannot cancel this frame');
      },
    },
    timers: time.timers,
    monotonicNow: () => 100 + time.clock.now(),
  });
  expect(frames.synchronizedWithPaint).toBe(false);
  const times: number[] = [];
  const cancelled = frames.request((at) => times.push(at));
  frames.cancel(cancelled);
  frames.cancel(cancelled);
  frames.request((at) => times.push(at));
  time.clock.advance(FRAME_MS);
  expect(times).toEqual([100 + time.clock.now()]);
});

test('a scheduled frame retains its original canceller when browser hooks change', () => {
  const cancelled: number[] = [];
  const view = {
    requestAnimationFrame: () => 42,
    cancelAnimationFrame: (handle: number) => {
      cancelled.push(handle);
    },
  };
  const time = createHarnessClock();
  const frames = createBrowserFramePort({
    view,
    timers: time.timers,
    monotonicNow: time.clock.now,
  });
  const handle = frames.request(() => undefined);
  view.cancelAnimationFrame = () => {
    throw new Error('wrong frame scheduler');
  };
  frames.cancel(handle);
  expect(cancelled).toEqual([42]);
});

test('before-paint listeners unsubscribe independently', () => {
  const time = createHarnessClock();
  const frames = createBrowserFramePort({
    view: {},
    timers: time.timers,
    monotonicNow: time.clock.now,
  });
  const called: string[] = [];
  const remove = frames.onBeforePostPaint(() => called.push('first'));
  frames.onBeforePostPaint(() => called.push('second'));
  frames.beforePostPaint();
  remove();
  frames.beforePostPaint();
  expect(called).toEqual(['first', 'second', 'second']);
});
