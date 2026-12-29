import { afterEach, describe, expect, test } from 'bun:test';
import {
  browserPaintSchedulers,
  installDeviceExperience,
} from '@platform/observability-client/experience-device';
import type { BrowserWindow } from '@platform/observability-client/experience-frames';
import {
  createExperienceRecorder,
  installExperience,
} from '@platform/observability-shared/experience-metrics';

type ForegroundPort = NonNullable<
  Parameters<typeof installDeviceExperience>[0]['foreground']
>;

type Listener = (event: { readonly timeStamp: number }) => void;

const WEBKIT = ['mark', 'measure', 'navigation', 'paint', 'resource'] as const;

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
  'setTimeout',
] as const;

function isBrowserWindowShape(candidate: object): candidate is BrowserWindow {
  return FAKE_WINDOW_MEMBERS.every((member) => member in candidate);
}

function asBrowserWindow(candidate: object): BrowserWindow {
  if (!isBrowserWindowShape(candidate))
    throw new Error('test window fake lacks a member the code reads');
  return candidate;
}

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

function createClock() {
  let now = 0;
  return {
    now: () => now,
    advanceTo: (ms: number) => {
      now = Math.max(now, ms);
    },
    block: (ms: number) => {
      now += ms;
    },
    timers: {
      setInterval: () => 0,
      clearInterval: () => undefined,
    },
  };
}

function createWebKitHost(clock: ReturnType<typeof createClock>) {
  const events = emitter();
  const document = {
    ...emitter(),
    visibilityState: 'visible',
    defaultView: events,
  };
  const frames: (() => void)[] = [];
  const timeouts: (() => void)[] = [];
  class Observer {
    static readonly supportedEntryTypes = WEBKIT;
    observe() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  const win = asBrowserWindow({
    ...events,
    document,
    PerformanceObserver: Observer,
    performance: {
      eventCounts: new Map<string, number>(),
      getEntriesByName: () => [],
      getEntriesByType: () => [],
    },
    localStorage: { getItem: () => null, setItem: () => undefined },
    location: { origin: 'https://app.example' },
    crossOriginIsolated: false,
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      frames.push(() => cb(clock.now()));
      return frames.length;
    },
    cancelAnimationFrame: () => undefined,
    setTimeout: (cb: () => void) => {
      timeouts.push(cb);
      return timeouts.length;
    },
  });
  return {
    win,
    fire: events.fire,
    flushFramesOnly: () => {
      for (const run of frames.splice(0)) run();
    },
    flushTimeoutsOnly: () => {
      for (const run of timeouts.splice(0)) run();
    },
    flushFrame: () => {
      for (const run of frames.splice(0)) run();
      for (const run of timeouts.splice(0)) run();
    },
  };
}

const releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

function installWebKitSession(options?: {
  readonly foreground?: ForegroundPort | undefined;
  readonly beforePostPaint?: ((run: () => void) => () => void) | undefined;
}) {
  const clock = createClock();
  const counted: string[] = [];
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
  const host = createWebKitHost(clock);
  releases.push(
    installDeviceExperience({
      window: host.win,
      now: clock.now,
      timers: clock.timers,
      paint: browserPaintSchedulers(host.win),
      send: () => undefined,
      foreground: options?.foreground,
      beforePostPaint: options?.beforePostPaint,
    })
  );
  return { clock, counted, host };
}

function scheduleAfterPaintWork(win: BrowserWindow, work: () => void): void {
  const enqueue = (): void => {
    win.setTimeout(work, 0);
  };
  win.requestAnimationFrame(enqueue);
}

describe('browserPaintSchedulers ordering with afterPaint timers', () => {
  test('measures painted input before post-paint setTimeout(0) work scheduled in the same frame', () => {
    const { clock, counted, host } = installWebKitSession();
    clock.advanceTo(1_000);
    host.fire('pointerup', 1_000);
    host.fire('click', 1_001);
    scheduleAfterPaintWork(host.win, () => clock.block(260));
    clock.advanceTo(1_016);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
      'input-fast:good',
      'input-tail:good',
    ]);
  });

  test('still records a real synchronous pre-paint stall over 200 ms as input-tail:bad', () => {
    const { clock, counted, host } = installWebKitSession();
    clock.advanceTo(1_000);
    host.fire('click', 1_000);
    clock.block(260);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:bad',
      'input-tail:bad',
    ]);
  });

  test('coalesces same-frame pointerup and click ahead of afterPaint scheduled inside pointerup', () => {
    const { clock, counted, host } = installWebKitSession();
    clock.advanceTo(1_000);
    host.fire('pointerup', 1_000);
    scheduleAfterPaintWork(host.win, () => clock.block(260));
    host.fire('click', 1_001);
    clock.advanceTo(1_016);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
      'input-fast:good',
      'input-tail:good',
    ]);
  });
});

describe('follow-up inputs blocked by post-paint work', () => {
  test('still records a follow-up tap blocked by a 260 ms afterPaint task as input-tail:bad', () => {
    const { clock, counted, host } = installWebKitSession();
    clock.advanceTo(1_000);
    host.fire('pointerup', 1_000);
    scheduleAfterPaintWork(host.win, () => clock.block(260));
    host.fire('click', 1_001);
    clock.advanceTo(1_016);
    host.flushFrame();

    host.fire('click', 1_050);
    clock.advanceTo(1_292);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
      'input-fast:good',
      'input-tail:good',
      'input-fast:bad',
      'input-tail:bad',
    ]);
  });
});

function createBeforePostPaintBus() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (run: () => void) => {
      listeners.add(run);
      return () => {
        listeners.delete(run);
      };
    },
    notify: () => {
      for (const run of listeners) run();
    },
  };
}

describe('beforePostPaint flushing for WebKit inputs', () => {
  test('flushes already-painted inputs before an earlier-registered same-frame afterPaint callback runs', () => {
    const bus = createBeforePostPaintBus();
    const { clock, counted, host } = installWebKitSession({
      beforePostPaint: bus.subscribe,
    });
    clock.advanceTo(1_000);
    scheduleAfterPaintWork(host.win, () => {
      bus.notify();
      clock.block(260);
    });
    host.fire('click', 1_001);
    clock.advanceTo(1_016);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
    ]);
  });

  test('never flushes inputs whose animation frame has not run yet when an earlier afterPaint blocks the next paint', () => {
    const bus = createBeforePostPaintBus();
    const { clock, counted, host } = installWebKitSession({
      beforePostPaint: bus.subscribe,
    });
    clock.advanceTo(1_000);
    scheduleAfterPaintWork(host.win, () => {
      bus.notify();
      clock.block(260);
    });
    clock.advanceTo(1_016);
    host.flushFramesOnly();

    host.fire('click', 1_017);
    host.flushTimeoutsOnly();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([]);

    clock.advanceTo(1_292);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:bad',
      'input-tail:bad',
    ]);
  });
});

describe('hidden inputs are dropped instead of recorded stale', () => {
  test('drops an input whose paint flush runs while hidden, then records the next input good', () => {
    const { clock, counted, host } = installWebKitSession();
    clock.advanceTo(1_000);
    host.fire('click', 1_000);
    clock.advanceTo(1_016);
    host.flushFramesOnly();
    Reflect.set(host.win.document, 'visibilityState', 'hidden');
    host.flushTimeoutsOnly();
    Reflect.set(host.win.document, 'visibilityState', 'visible');
    clock.advanceTo(2_000);
    host.fire('click', 2_000);
    clock.advanceTo(2_016);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
    ]);
  });
});

describe('native foreground lifecycle cancellation for WebKit inputs', () => {
  test('cancels pending inputs when native lifecycle backgrounds while document stays visible', () => {
    let active = true;
    const listeners = new Set<() => void>();
    const foreground: ForegroundPort = {
      isForeground: () => active,
      onBackground: (run) => {
        listeners.add(run);
        return () => listeners.delete(run);
      },
    };
    const { clock, counted, host } = installWebKitSession({ foreground });
    clock.advanceTo(1_000);
    host.fire('pointerup', 1_000);
    host.fire('click', 1_002);
    clock.advanceTo(1_008);
    active = false;
    for (const run of listeners) run();
    clock.advanceTo(25_000);
    active = true;
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([]);

    active = false;
    host.fire('click', 25_005);
    clock.advanceTo(40_000);
    active = true;
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([]);

    host.fire('click', 40_010);
    clock.advanceTo(40_026);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('input-'))).toEqual([
      'input-fast:good',
      'input-tail:good',
    ]);
  });
});

describe('native foreground lifecycle cancellation for resize frames', () => {
  test('cancels pending resize frames when native lifecycle backgrounds while document stays visible', () => {
    let active = true;
    const listeners = new Set<() => void>();
    const foreground: ForegroundPort = {
      isForeground: () => active,
      onBackground: (run) => {
        listeners.add(run);
        return () => listeners.delete(run);
      },
    };
    const { clock, counted, host } = installWebKitSession({ foreground });
    clock.advanceTo(1_000);
    host.fire('resize', 1_000);
    clock.advanceTo(1_010);
    host.flushFrame();
    active = false;
    for (const run of listeners) run();
    clock.advanceTo(25_000);
    host.fire('resize', 25_000);
    host.flushFrame();
    expect(counted.filter((entry) => entry.startsWith('resize-frame'))).toEqual(
      []
    );
  });
});
