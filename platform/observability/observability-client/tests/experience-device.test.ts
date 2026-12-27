import { afterEach, describe, expect, test } from 'bun:test';
import {
  installDeviceExperience,
  personDeviceOs,
} from '@platform/observability-client/experience-device';
import type { BrowserWindow } from '@platform/observability-client/experience-frames';
import {
  markAppUsable,
  rememberAppUsable,
} from '@platform/observability-client/experience-launch';
import {
  createExperienceRecorder,
  installExperience,
} from '@platform/observability-shared/experience-metrics';

type Listener = (event: { readonly timeStamp: number }) => void;

function emitter() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener(type: string, listener: Listener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener);
    },
    fire(type: string, timeStamp: number) {
      for (const listener of listeners.get(type) ?? []) listener({ timeStamp });
    },
  };
}

const MAX_FIRINGS_PER_ADVANCE = 1_000_000;

function virtualClock() {
  let now = 0;
  let next = 0;
  const intervals = new Map<
    number,
    { due: number; ms: number; run: () => void }
  >();
  const earliest = () =>
    [...intervals.values()].reduce<{
      due: number;
      ms: number;
      run: () => void;
    } | null>(
      (soonest, interval) =>
        soonest === null || interval.due < soonest.due ? interval : soonest,
      null
    );
  return {
    now: () => now,
    timers: {
      setInterval: (run: () => void, ms: number) => {
        next += 1;
        intervals.set(next, { due: now + ms, ms, run });
        return next;
      },
      clearInterval: (handle: unknown) => {
        if (typeof handle === 'number') intervals.delete(handle);
      },
    },
    block(ms: number) {
      now += ms;
    },
    advanceTo(to: number) {
      for (let fired = 0; fired < MAX_FIRINGS_PER_ADVANCE; fired++) {
        const soonest = earliest();
        if (soonest === null || soonest.due > to) {
          now = Math.max(now, to);
          return;
        }
        now = Math.max(now, soonest.due);
        soonest.due = now + soonest.ms;
        soonest.run();
      }
      throw new Error(`virtual clock advanced past ${to} without settling`);
    },
  };
}

const FAKE_WINDOW_MEMBERS = [
  'addEventListener',
  'removeEventListener',
  'document',
  'PerformanceObserver',
  'performance',
  'localStorage',
  'location',
  'crossOriginIsolated',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const;

function isBrowserWindowShape(candidate: object): candidate is BrowserWindow {
  return FAKE_WINDOW_MEMBERS.every((member) => member in candidate);
}

function asBrowserWindow(candidate: object): BrowserWindow {
  if (!isBrowserWindowShape(candidate))
    throw new Error('test window fake lacks a member the code reads');
  return candidate;
}

function visibleDocument(defaultView: ReturnType<typeof emitter>) {
  return { ...emitter(), visibilityState: 'visible', defaultView };
}

function fakeWindow(
  supportedEntryTypes: readonly string[],
  usedHeapBytes?: number
) {
  const events = emitter();
  const document = visibleDocument(events);
  const eventCounts = new Map<string, number>();
  const queued: { name: string; duration: number }[] = [];
  class Observer {
    static readonly supportedEntryTypes = supportedEntryTypes;
    observe() {}
    disconnect() {}
    takeRecords() {
      return queued.splice(0);
    }
  }
  const window = {
    ...events,
    document,
    PerformanceObserver: Observer,
    performance: {
      eventCounts,
      ...(usedHeapBytes === undefined
        ? {}
        : { memory: { usedJSHeapSize: usedHeapBytes } }),
      getEntriesByName: () => [],
      getEntriesByType: () => [],
    },
    localStorage: { getItem: () => null, setItem: () => undefined },
    location: { origin: 'https://app.example' },
    crossOriginIsolated: false,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => undefined,
  };
  return {
    window: asBrowserWindow(window),
    fire: events.fire,
    dispatch(type: string) {
      eventCounts.set(type, (eventCounts.get(type) ?? 0) + 1);
    },
    paintedSlowly(name: string, duration: number) {
      queued.push({ name, duration });
    },
    hide() {
      document.visibilityState = 'hidden';
      document.fire('visibilitychange', 0);
    },
    show() {
      document.visibilityState = 'visible';
      document.fire('visibilitychange', 0);
    },
    blur() {
      events.fire('blur', 0);
    },
    freeze() {
      document.fire('freeze', 0);
    },
  };
}

function fakePaint() {
  const frames: (() => void)[] = [];
  const tasks: (() => void)[] = [];
  return {
    frames,
    paint: {
      frame: (run: () => void) => frames.push(run),
      task: (run: () => void) => tasks.push(run),
    },
    drawFrame() {
      for (const run of frames.splice(0)) run();
      for (const run of tasks.splice(0)) run();
    },
  };
}

const releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

function install(
  supportedEntryTypes: readonly string[],
  usedHeapBytes?: number
) {
  const clock = virtualClock();
  const counted: string[] = [];
  const sent: string[][] = [];
  releases.push(
    installExperience(
      createExperienceRecorder({
        os: 'ios',
        now: clock.now,
        metric: (_value, dimensions) => {
          counted.push(
            `${dimensions['app.experience.target']}:${dimensions['app.outcome']}`
          );
          return true;
        },
      })
    )
  );
  const page = fakeWindow(supportedEntryTypes, usedHeapBytes);
  const painted = fakePaint();
  releases.push(
    installDeviceExperience({
      window: page.window,
      now: clock.now,
      timers: clock.timers,
      paint: painted.paint,
      send: () => sent.push([...counted]),
    })
  );
  return { clock, counted, page, painted, sent };
}

const WEBKIT = ['mark', 'measure', 'navigation', 'paint', 'resource'] as const;

describe('a browser without Event Timing or long frames', () => {
  test('times each input from its event to the first task after the next frame', () => {
    const { clock, counted, page, painted } = install(WEBKIT);
    clock.advanceTo(1_000);
    page.fire('pointerdown', 995);
    clock.advanceTo(1_030);
    painted.drawFrame();
    page.fire('click', 1_100);
    clock.advanceTo(1_400);
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
      'input-fast:bad',
      'input-tail:bad',
    ]);
  });

  test('a heartbeat late beyond its period makes an idle minute busy', () => {
    const { clock, counted } = install(WEBKIT);
    clock.advanceTo(20_000);
    clock.block(700);
    clock.advanceTo(60_000);
    expect(counted.filter((c) => c.startsWith('idle-quiet'))).toEqual([
      'idle-quiet:bad',
    ]);
    clock.advanceTo(120_000);
    expect(counted.filter((c) => c.startsWith('idle-quiet'))).toEqual([
      'idle-quiet:bad',
      'idle-quiet:good',
    ]);
  });

  test('records no layout stability and no idle memory, having neither', () => {
    const { clock, counted, page } = install(WEBKIT);
    clock.advanceTo(400_000);
    page.hide();
    expect(counted).toContain('session-without-crash:good');
    expect(counted.some((c) => c.startsWith('layout-stable'))).toBe(false);
    expect(counted.some((c) => c.startsWith('idle-memory'))).toBe(false);
  });
});

describe('inputs interrupted by hiding a browser without Event Timing', () => {
  test('an input interrupted by hiding the page is not timed across the background spell', () => {
    const { clock, counted, page, painted } = install(WEBKIT);
    clock.advanceTo(1_000);
    page.fire('pointerdown', 1_000);
    page.fire('pointerup', 1_002);
    page.fire('click', 1_004);
    clock.advanceTo(1_008);
    page.hide();
    clock.advanceTo(61_000);
    page.show();
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([]);

    page.fire('click', 61_010);
    clock.advanceTo(61_026);
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
    ]);
  });

  test('an input fired while the page is hidden is not timed on return', () => {
    const { clock, counted, page, painted } = install(WEBKIT);
    clock.advanceTo(1_000);
    page.hide();
    page.fire('click', 1_005);
    clock.advanceTo(31_000);
    page.show();
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([]);
  });
});

describe('inputs interrupted by blurring or freezing a browser without Event Timing', () => {
  test('an input interrupted by window blur while still visible is not timed across the unfocused spell', () => {
    const { clock, counted, page, painted } = install(WEBKIT);
    clock.advanceTo(1_000);
    page.fire('pointerdown', 1_000);
    page.fire('pointerup', 1_002);
    page.fire('click', 1_004);
    clock.advanceTo(1_008);
    page.blur();
    clock.advanceTo(15_000);
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([]);

    page.fire('click', 15_010);
    clock.advanceTo(15_026);
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
    ]);
  });

  test('an input interrupted by freezing the page is not timed on resume', () => {
    const { clock, counted, page, painted } = install(WEBKIT);
    clock.advanceTo(1_000);
    page.fire('click', 1_000);
    clock.advanceTo(1_006);
    page.freeze();
    clock.advanceTo(45_000);
    painted.drawFrame();
    expect(counted.filter((c) => c.startsWith('input-'))).toEqual([]);
  });
});

// regression: idle-memory-never-counted-once-the-app-was-backgrounded
describe('memory of an app left in the background', () => {
  const memory = (counted: readonly string[]) =>
    counted.filter((c) => c.startsWith('idle-memory'));

  test('is read once, five minutes after the last input', () => {
    const { clock, counted, page } = install(WEBKIT, 40_000_000);
    clock.advanceTo(30_000);
    page.hide();
    clock.advanceTo(290_000);
    expect(memory(counted)).toEqual([]);
    clock.advanceTo(900_000);
    expect(memory(counted)).toEqual(['idle-memory:good']);
  });

  test('is read on return when the browser froze the page meanwhile', () => {
    const { clock, counted, page } = install(WEBKIT, 200_000_000);
    clock.advanceTo(30_000);
    page.hide();
    clock.block(600_000);
    page.show();
    expect(memory(counted)).toEqual(['idle-memory:bad']);
  });

  // regression: idle-memory-reading-left-unsent-on-a-hidden-page
  test('is sent as soon as it is read, before the page can be dropped', () => {
    const { clock, page, sent } = install(WEBKIT, 40_000_000);
    clock.advanceTo(30_000);
    page.hide();
    clock.advanceTo(290_000);
    expect(sent).toEqual([]);
    clock.advanceTo(900_000);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('idle-memory:good');
  });

  test('is not read for an app brought back within five minutes', () => {
    const { clock, counted, page } = install(WEBKIT, 40_000_000);
    clock.advanceTo(30_000);
    page.hide();
    clock.advanceTo(200_000);
    page.show();
    clock.advanceTo(450_000);
    expect(memory(counted)).toEqual([]);
  });
});

describe('minutes on screen in a browser without long frames', () => {
  test('a heartbeat late by a tenth of a second marks the minute on screen as frozen', () => {
    const { clock, counted } = install(WEBKIT);
    clock.advanceTo(20_000);
    clock.block(170);
    clock.advanceTo(60_000);
    expect(counted.filter((c) => c.startsWith('minute-without-'))).toEqual([
      'minute-without-freeze:bad',
      'minute-without-lag:bad',
    ]);
    clock.advanceTo(120_000);
    expect(
      counted.filter((c) => c.startsWith('minute-without-')).slice(2)
    ).toEqual(['minute-without-freeze:good', 'minute-without-lag:good']);
  });

  test('hiding the app counts the part of a minute it was on screen', () => {
    const { clock, counted, page } = install(WEBKIT);
    clock.advanceTo(5_000);
    page.hide();
    expect(counted.filter((c) => c.startsWith('minute-without-'))).toEqual([
      'minute-without-freeze:good',
      'minute-without-lag:good',
    ]);
  });
});

test('where Event Timing and long tasks exist, the page times nothing itself', () => {
  const { clock, counted, page, painted } = install([
    ...WEBKIT,
    'event',
    'longtask',
  ]);
  page.fire('click', 10);
  clock.block(5_000);
  clock.advanceTo(60_000);
  expect(painted.frames).toEqual([]);
  expect(counted).toEqual([
    'minute-without-freeze:good',
    'minute-without-lag:good',
    'idle-quiet:good',
  ]);
});

describe('an app that became usable before telemetry started', () => {
  // regression: launch-measured-from-late-telemetry-start
  test('is measured to the moment it became usable, not to the moment telemetry arrived', () => {
    const clock = virtualClock();
    rememberAppUsable(clock.now);
    clock.advanceTo(1_200);
    markAppUsable();
    clock.advanceTo(2_700);
    const recorded: { stage: string; value: number | boolean | null }[] = [];
    releases.push(
      installExperience({
        record: (stage, value) => recorded.push({ stage, value }),
        begin: () => () => undefined,
        resizeBurst: () => undefined,
        dispose: () => undefined,
      })
    );
    releases.push(
      installDeviceExperience({
        window: fakeWindow(WEBKIT).window,
        now: clock.now,
        timers: clock.timers,
        paint: fakePaint().paint,
        send: () => undefined,
      })
    );
    expect(recorded.filter((entry) => entry.stage === 'cold-launch')).toEqual([
      { stage: 'cold-launch', value: 1_200 },
    ]);
  });
});

// regression: quick-inputs-lost-when-the-page-closed
describe('a browser with Event Timing, which reports only the slower inputs', () => {
  const EVENT_TIMING = [...WEBKIT, 'event', 'longtask'] as const;
  const fast = (counted: readonly string[]) =>
    counted.filter((entry) => entry.startsWith('input-fast:'));

  test('counts quick inputs while the page is still open, once each', () => {
    const { clock, counted, page } = install(EVENT_TIMING);
    page.dispatch('pointerdown');
    page.dispatch('click');
    page.dispatch('click');
    page.paintedSlowly('click', 120);
    clock.advanceTo(10_000);
    expect(fast(counted).toSorted()).toEqual([
      'input-fast:bad',
      'input-fast:good',
      'input-fast:good',
    ]);
    page.hide();
    expect(fast(counted)).toHaveLength(3);
  });

  test('an input still waiting to paint is not counted as quick', () => {
    const { clock, counted, page } = install(EVENT_TIMING);
    clock.advanceTo(4_999);
    page.dispatch('click');
    clock.advanceTo(5_000);
    expect(fast(counted)).toEqual([]);
    page.paintedSlowly('click', 400);
    clock.advanceTo(60_000);
    expect(fast(counted)).toEqual(['input-fast:bad']);
  });
});

function deviceDriven(webdriver: boolean | undefined): BrowserWindow {
  return asBrowserWindow({
    ...fakeWindow(WEBKIT).window,
    navigator: {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      ...(webdriver === undefined ? {} : { webdriver }),
    },
  });
}

// regression: automated-browsers-counted-as-people
describe('whose device the experience belongs to', () => {
  test('a browser driven by automation is not a person and records no device experience', () => {
    expect(personDeviceOs(deviceDriven(true))).toBeUndefined();
  });

  test('a person at their device is measured on its platform', () => {
    expect(personDeviceOs(deviceDriven(false))).toBe('ios');
    expect(personDeviceOs(deviceDriven(undefined))).toBe('ios');
  });
});

describe('immediate crash recording', () => {
  test('a crash records session-without-crash:bad and flushes immediately without double-counting on hide', () => {
    const { counted, page, sent } = install(WEBKIT);
    page.fire('error', 0);
    expect(counted).toContain('session-without-crash:bad');
    expect(sent).toHaveLength(1);
    page.hide();
    expect(
      counted.filter((c) => c.startsWith('session-without-crash:'))
    ).toEqual(['session-without-crash:bad']);
  });

  test('a vite preload error immediately counts as a crash', () => {
    const { counted, page, sent } = install(WEBKIT);
    page.fire('vite:preloadError', 0);
    expect(counted).toContain('session-without-crash:bad');
    expect(sent).toHaveLength(1);
  });
});
