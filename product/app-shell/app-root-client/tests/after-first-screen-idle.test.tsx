// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AfterFirstScreenIdle,
  AfterFirstScreenShown,
  preloadAfterTap,
} from '@product/app-root-client/after-first-screen-idle';
import { afterNextPaint } from '@product/app-root-client/turn-gap';
import { fireEvent, render } from '@solidjs/testing-library';

const UNTOUCHED_VISIT_BUDGET_MS = 10_000;

function firstVisit() {
  const time = createHarnessClock();
  let starts = 0;
  const view = render(() => (
    <AfterFirstScreenIdle
      timers={time.timers}
      onDue={() => {
        starts += 1;
      }}
    />
  ));
  return { time, unmount: view.unmount, starts: () => starts };
}

// regression: untouched-first-visit-has-no-account-for-a-minute
test('a first visit nobody touches gets its account and database within seconds', () => {
  const visit = firstVisit();
  expect(visit.starts()).toBe(0);
  visit.time.clock.advance(UNTOUCHED_VISIT_BUDGET_MS);
  expect(visit.starts()).toBe(1);
  visit.unmount();
});

test('a visitor who acts first starts it at once, and only once', () => {
  const visit = firstVisit();
  fireEvent(document, new Event('app:prefetch-now'));
  expect(visit.starts()).toBe(1);
  visit.time.clock.advance(UNTOUCHED_VISIT_BUDGET_MS);
  expect(visit.starts()).toBe(1);
  visit.unmount();
});

const PROMPT_TAP_MS = 1_000;
const QUIET_TURN_MS = 32;

function heldFrames() {
  const waiting: ((timestampMs: number) => void)[] = [];
  return {
    frame: {
      request: (callback: (timestampMs: number) => void) =>
        waiting.push(callback),
    },
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

async function drain(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
}

async function paintFrame(
  time: ReturnType<typeof createHarnessClock>,
  frames: ReturnType<typeof heldFrames>
): Promise<void> {
  await drain();
  frames.paint();
  await drain();
  time.clock.advance(0);
  await drain();
}

function firstVisitDatabase() {
  const time = createHarnessClock();
  const frames = heldFrames();
  let opens = 0;
  const view = render(() => (
    <AfterFirstScreenShown
      timers={time.timers}
      frame={frames.frame}
      onDue={() => {
        opens += 1;
      }}
    />
  ));
  return {
    time,
    paint: () => paintFrame(time, frames),
    unmount: view.unmount,
    opens: () => opens,
  };
}

test('the database opens before a visitor who takes a moment first taps', async () => {
  const visit = firstVisitDatabase();
  expect(visit.opens()).toBe(0);
  visit.time.clock.advance(PROMPT_TAP_MS / 2);
  await visit.paint();
  expect(visit.opens()).toBe(1);
  fireEvent(document, new Event('app:prefetch-now'));
  await visit.paint();
  expect(visit.opens()).toBe(1);
  visit.unmount();
});

test('an interaction that comes first is painted before the database opens', async () => {
  const visit = firstVisitDatabase();
  fireEvent(document, new Event('app:prefetch-now'));
  await drain();
  expect(visit.opens()).toBe(0);
  await visit.paint();
  expect(visit.opens()).toBe(1);
  visit.unmount();
});

test('a visitor who leaves before the database opens does not open it', async () => {
  const visit = firstVisitDatabase();
  fireEvent(document, new Event('app:prefetch-now'));
  visit.unmount();
  await visit.paint();
  expect(visit.opens()).toBe(0);
});

async function untilPreloaded(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 20 && !done(); turn += 1) await Bun.sleep(1);
}

// regression: first-tap-preloads-code-in-its-own-task
test('preloads asked for by one tap wait for its paint, then for quiet, and are spaced apart', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  const foreground = installForegroundWork(
    time.clock,
    time.timers,
    () => undefined
  );
  const loaded: string[] = [];
  try {
    const release = foreground.hold();
    for (const name of ['navigation', 'agent']) {
      preloadAfterTap({
        timers: time.timers,
        frame: frames.frame,
        preload: () => loaded.push(name),
      });
    }
    await drain();
    await paintFrame(time, frames);
    time.clock.advance(5_000);
    await Bun.sleep(5);
    expect(loaded).toEqual([]);
    release();
    time.clock.advance(QUIET_TURN_MS);
    await Bun.sleep(1);
    expect(loaded).toEqual(['navigation']);
    time.clock.advance(QUIET_TURN_MS);
    await Bun.sleep(1);
    expect(loaded).toEqual(['navigation', 'agent']);
  } finally {
    foreground.dispose();
  }
});

// regression: background-startup-delays-the-tapped-screen
test('work behind the first tap never takes the paint turn of the screen that was tapped', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  let shown = false;
  const view = render(() => (
    <AfterFirstScreenShown
      timers={time.timers}
      frame={frames.frame}
      onDue={() => undefined}
    />
  ));
  fireEvent(document, new Event('app:prefetch-now'));
  preloadAfterTap({
    timers: time.timers,
    frame: frames.frame,
    preload: () => undefined,
  });
  void afterNextPaint(time.timers, frames.frame).then(() => {
    shown = true;
  });
  await paintFrame(time, frames);
  expect(shown).toBe(true);
  view.unmount();
});

test('a preload whose app has closed never runs', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  let loads = 0;
  const cancel = preloadAfterTap({
    timers: time.timers,
    frame: frames.frame,
    preload: () => {
      loads += 1;
    },
  });
  cancel();
  await paintFrame(time, frames);
  await untilPreloaded(() => loads > 0);
  expect(loads).toBe(0);
});
