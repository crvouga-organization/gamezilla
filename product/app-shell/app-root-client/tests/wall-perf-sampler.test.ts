import { expect, test } from 'bun:test';
import type { Timers } from '@platform/clock-shared/types';
import { createWallPerfSampler } from '@product/app-root-client/wall';

function fakeTimers() {
  let interval: (() => void) | null = null;
  let nextHandle = 1;
  const timers: Timers = {
    setTimeout: () => nextHandle++,
    clearTimeout: () => undefined,
    setInterval: (fn) => {
      interval = fn;
      return nextHandle++;
    },
    clearInterval: () => {
      interval = null;
    },
  };
  return {
    timers,
    hasInterval: () => interval !== null,
    tick: () => interval?.(),
  };
}

function fakeFrames() {
  let pending: ((ts: number) => void) | null = null;
  const frames = {
    requestAnimationFrame: (cb: (ts: number) => void) => {
      pending = cb;
      return 1;
    },
    cancelAnimationFrame: () => {
      pending = null;
    },
  };
  return {
    frames,
    hasPending: () => pending !== null,
    drive: (ts: number) => {
      const cb = pending;
      if (cb === null) throw new Error('no pending frame callback');
      pending = null;
      cb(ts);
    },
  };
}

function fakeVisibility() {
  let hidden = false;
  const listeners = new Set<() => void>();
  return {
    port: {
      isVisible: () => !hidden,
      subscribe: (hear: () => void) => {
        listeners.add(hear);
        return () => {
          listeners.delete(hear);
        };
      },
    },
    setHidden: (value: boolean) => {
      hidden = value;
      for (const hear of [...listeners]) hear();
    },
  };
}

function setup() {
  const timers = fakeTimers();
  const frames = fakeFrames();
  const visibility = fakeVisibility();
  const sampler = createWallPerfSampler({
    timers: timers.timers,
    frames: frames.frames,
    visibility: visibility.port,
  });
  sampler.start();
  return { sampler, timers, frames, visibility };
}

function driveGaps(
  frames: ReturnType<typeof fakeFrames>,
  lastTs: number,
  gaps: readonly number[]
): number {
  let ts = lastTs;
  for (const gap of gaps) {
    ts += gap;
    frames.drive(ts);
  }
  return ts;
}

function driveSteady(
  frames: ReturnType<typeof fakeFrames>,
  lastTs: number,
  intervals: number,
  hz: number
): number {
  return driveGaps(
    frames,
    lastTs,
    Array.from({ length: intervals }, () => 1000 / hz)
  );
}

function firstFrame(frames: ReturnType<typeof fakeFrames>, ts = 1000): number {
  frames.drive(ts);
  return ts;
}

test.each([60, 90, 120])(
  'steady %i Hz frames report fps %i with no slow or frozen frames',
  (hz) => {
    const { sampler, timers, frames } = setup();
    driveSteady(frames, firstFrame(frames), hz, hz);
    timers.tick();
    const snap = sampler.getSnapshot();
    expect(snap.fps).toBe(hz);
    expect(snap.slowFramePct).toBe(0);
    expect(snap.frozenFramePct).toBe(0);
  }
);

test('startup with a single frame reports no fps and no slow frames', () => {
  const { sampler, timers, frames } = setup();
  firstFrame(frames);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.fps).toBe(0);
  expect(snap.slowFramePct).toBe(0);
  expect(snap.frozenFramePct).toBe(0);
});

test('jitter that still lands on the next refresh is not slow at 60 Hz', () => {
  const { sampler, timers, frames } = setup();
  driveGaps(
    frames,
    firstFrame(frames),
    Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 15 : 22))
  );
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(0);
  expect(snap.frozenFramePct).toBe(0);
});

test('jitter that still lands on the next refresh is not slow at 120 Hz', () => {
  const { sampler, timers, frames } = setup();
  driveGaps(
    frames,
    firstFrame(frames),
    Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 7 : 12))
  );
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(0);
  expect(snap.frozenFramePct).toBe(0);
});

test.each([60, 90, 120])(
  'one missed refresh at %i Hz counts as one slow interval',
  (hz) => {
    const { sampler, timers, frames } = setup();
    const ts = driveSteady(frames, firstFrame(frames), 20, hz);
    driveGaps(frames, ts, [2 * (1000 / hz)]);
    timers.tick();
    const snap = sampler.getSnapshot();
    expect(snap.slowFramePct).toBe(4.8);
    expect(snap.frozenFramePct).toBe(0);
  }
);

test('a 13 ms gap is a missed refresh at 120 Hz but not at 60 Hz', () => {
  const fast = setup();
  const fastTs = driveSteady(fast.frames, firstFrame(fast.frames), 20, 120);
  driveGaps(fast.frames, fastTs, [13]);
  fast.timers.tick();
  expect(fast.sampler.getSnapshot().slowFramePct).toBe(4.8);

  const slow = setup();
  const slowTs = driveSteady(slow.frames, firstFrame(slow.frames), 20, 60);
  driveGaps(slow.frames, slowTs, [13]);
  slow.timers.tick();
  expect(slow.sampler.getSnapshot().slowFramePct).toBe(0);
});

test('a gap with several missed refreshes counts as one slow interval', () => {
  const { sampler, timers, frames } = setup();
  const ts = driveSteady(frames, firstFrame(frames), 10, 60);
  driveGaps(frames, ts, [100]);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(9.1);
  expect(snap.frozenFramePct).toBe(0);
});

test('an 800 ms stall while visible is frozen and slow', () => {
  const { sampler, timers, frames } = setup();
  const ts = driveSteady(frames, firstFrame(frames), 10, 60);
  driveGaps(frames, ts, [800]);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(9.1);
  expect(snap.frozenFramePct).toBe(9.1);
  expect(snap.fps).toBe(11);
});

test('a 5000 ms stall while visible still registers as frozen', () => {
  const { sampler, timers, frames } = setup();
  const ts = driveSteady(frames, firstFrame(frames), 10, 60);
  driveGaps(frames, ts, [5000]);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(9.1);
  expect(snap.frozenFramePct).toBe(9.1);
});

test('hidden time is not counted and samples before hiding are kept', () => {
  const { sampler, timers, frames, visibility } = setup();
  let ts = driveSteady(frames, firstFrame(frames), 10, 60);
  ts = driveGaps(frames, ts, [2 * (1000 / 60)]);
  visibility.setHidden(true);
  ts += 5000;
  visibility.setHidden(false);
  frames.drive(ts);
  driveSteady(frames, ts, 10, 60);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.fps).toBe(57);
  expect(snap.slowFramePct).toBe(4.8);
  expect(snap.frozenFramePct).toBe(0);
});

test('a frame delivered while hidden is not counted', () => {
  const { sampler, timers, frames, visibility } = setup();
  let ts = driveSteady(frames, firstFrame(frames), 10, 60);
  visibility.setHidden(true);
  ts += 1000;
  frames.drive(ts);
  visibility.setHidden(false);
  ts += 1000;
  driveSteady(frames, ts, 10, 60);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(0);
  expect(snap.frozenFramePct).toBe(0);
});

test('a single short gap does not switch the cadence from 60 Hz', () => {
  const { sampler, timers, frames } = setup();
  let ts = driveSteady(frames, firstFrame(frames), 20, 60);
  ts = driveGaps(frames, ts, [8]);
  driveGaps(frames, ts, [17]);
  timers.tick();
  expect(sampler.getSnapshot().slowFramePct).toBe(0);
});

test('a sustained 60 Hz cadence after 120 Hz settles across emit buckets', () => {
  const { sampler, timers, frames } = setup();
  let ts = driveSteady(frames, firstFrame(frames), 20, 120);
  ts = driveSteady(frames, ts, 100, 60);
  timers.tick();
  ts = driveSteady(frames, ts, 10, 60);
  driveGaps(frames, ts, [17]);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.slowFramePct).toBe(0);
  expect(snap.frozenFramePct).toBe(0);
});

test('a sustained 120 Hz cadence is detected after a 60 Hz start', () => {
  const { sampler, timers, frames } = setup();
  let ts = driveSteady(frames, firstFrame(frames), 20, 60);
  ts = driveSteady(frames, ts, 10, 120);
  driveGaps(frames, ts, [13]);
  timers.tick();
  expect(sampler.getSnapshot().slowFramePct).toBe(3.2);
});

test('duplicate timestamps are not counted as frames', () => {
  const { sampler, timers, frames } = setup();
  frames.drive(1000);
  frames.drive(1000);
  frames.drive(1000 + 1000 / 60);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.fps).toBe(60);
  expect(snap.slowFramePct).toBe(0);
});

test('stop cancels the frame chain and the emit timer', () => {
  const { sampler, timers, frames } = setup();
  expect(frames.hasPending()).toBe(true);
  expect(timers.hasInterval()).toBe(true);
  sampler.stop();
  expect(frames.hasPending()).toBe(false);
  expect(timers.hasInterval()).toBe(false);
});

test('starting twice keeps a single frame chain', () => {
  const { sampler, frames } = setup();
  sampler.start();
  expect(frames.hasPending()).toBe(true);
  frames.drive(1000);
  expect(frames.hasPending()).toBe(true);
});

test('INP, LCP, CLS and long-task snapshot fields start empty without a browser', () => {
  const { sampler, timers, frames } = setup();
  driveSteady(frames, firstFrame(frames), 60, 60);
  timers.tick();
  const snap = sampler.getSnapshot();
  expect(snap.inpMs).toBeNull();
  expect(snap.inpTarget).toBeNull();
  expect(snap.longestScript).toBeNull();
  expect(snap.lcpMs).toBeNull();
  expect(snap.cls).toBeNull();
  expect(snap.longTaskCount).toBe(0);
  expect(snap.maxLongTaskMs).toBe(0);
});

test('subscribers receive the flushed snapshot on each emit', () => {
  const { sampler, timers, frames } = setup();
  const seen: number[] = [];
  sampler.subscribe((snap) => seen.push(snap.fps));
  driveSteady(frames, firstFrame(frames), 60, 60);
  timers.tick();
  expect(seen.at(-1)).toBe(60);
});
