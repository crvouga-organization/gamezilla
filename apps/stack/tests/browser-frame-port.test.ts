import { expect, test } from 'bun:test';
import { createBrowserFramePort } from '@apps/stack/browser-frame-port';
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
    now: time.clock.now,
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
    now: time.clock.now,
    monotonicNow: time.clock.now,
  });
  const ran: string[] = [];
  expect(frames.synchronizedWithPaint).toBe(false);
  frames.cancel(frames.request(() => void ran.push('cancelled')));
  frames.request(() => void ran.push('kept'));
  time.clock.advance(FRAME_MS);
  expect(ran).toEqual(['kept']);
});
