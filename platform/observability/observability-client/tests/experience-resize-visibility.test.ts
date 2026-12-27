import { afterEach, describe, expect, test } from 'bun:test';
import {
  type BrowserWindow,
  type ForegroundPort,
  installResizeExperience,
} from '@platform/observability-client/experience-frames';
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
    fire(type: string, timeStamp = 0) {
      for (const listener of listeners.get(type) ?? []) listener({ timeStamp });
    },
  };
}

const WINDOW_KEYS = [
  'addEventListener',
  'removeEventListener',
  'document',
  'screen',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const;

function isBrowserWindowShape(candidate: object): candidate is BrowserWindow {
  return WINDOW_KEYS.every((key) => key in candidate);
}

function asBrowserWindow(candidate: object): BrowserWindow {
  if (!isBrowserWindowShape(candidate))
    throw new Error('fake window missing required members');
  return candidate;
}

function createFakeResizeWindow() {
  const winEvents = emitter();
  const docEvents = emitter();
  const orientation = emitter();
  const document = {
    ...docEvents,
    visibilityState: 'visible',
    defaultView: winEvents,
  };
  let rafId = 0;
  const rafs = new Map<number, FrameRequestCallback>();
  const window = asBrowserWindow({
    ...winEvents,
    document,
    screen: { orientation },
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      rafId += 1;
      rafs.set(rafId, cb);
      return rafId;
    },
    cancelAnimationFrame: (id: number) => {
      rafs.delete(id);
    },
  });
  return { window, winEvents, docEvents, orientation, document, rafs };
}

function createNativeLifecycle() {
  let active = true;
  const listeners = new Set<() => void>();
  const port: ForegroundPort = {
    isForeground: () => active,
    onBackground: (run) => {
      listeners.add(run);
      return () => listeners.delete(run);
    },
  };
  return {
    port,
    background: () => {
      active = false;
      for (const run of [...listeners]) run();
    },
    foreground: () => {
      active = true;
    },
  };
}

function countedExperience(now: () => number) {
  const counted: string[] = [];
  const cadences: string[] = [];
  const dispose = installExperience(
    createExperienceRecorder({
      os: 'ios',
      now,
      metric: (_value, dimensions) => {
        counted.push(
          `${dimensions['app.experience.target']}:${dimensions['app.outcome']}`
        );
        return true;
      },
      cadenceMetric: (value, dimensions) => {
        cadences.push(
          `${dimensions['app.display.cadence']}:${dimensions['app.outcome']}:${value}`
        );
        return true;
      },
    })
  );
  return { counted, cadences, dispose };
}

function resizeHarness(options?: { readonly nativeLifecycle?: boolean }) {
  const fake = createFakeResizeWindow();
  const native = options?.nativeLifecycle ? createNativeLifecycle() : undefined;
  let now = 0;
  const {
    counted,
    cadences,
    dispose: disposeExperience,
  } = countedExperience(() => now);
  const disposeResize = installResizeExperience({
    window: fake.window,
    now: () => now,
    foreground: native?.port,
  });
  return {
    counted,
    cadences,
    setNow: (ms: number) => {
      now = ms;
    },
    resize: () => fake.winEvents.fire('resize', now),
    rotate: () => fake.orientation.fire('change', now),
    hide: () => {
      fake.document.visibilityState = 'hidden';
      fake.docEvents.fire('visibilitychange', now);
    },
    show: () => {
      fake.document.visibilityState = 'visible';
      fake.docEvents.fire('visibilitychange', now);
    },
    background: () => native?.background(),
    foreground: () => native?.foreground(),
    freeze: () => fake.docEvents.fire('freeze', now),
    pagehide: () => fake.winEvents.fire('pagehide', now),
    stepFrame: (at: number) => {
      const pending = [...fake.rafs.entries()];
      fake.rafs.clear();
      for (const [, cb] of pending) cb(at);
    },
    pendingFrames: () => fake.rafs.size,
    dispose: () => {
      disposeResize();
      disposeExperience();
    },
  };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('resize frame timing across visibility changes', () => {
  test('hiding the page cancels active resize timing and ignores hidden resizes', () => {
    const harness = resizeHarness();
    cleanups.push(harness.dispose);

    harness.setNow(1_000);
    harness.resize();
    harness.stepFrame(1_010);
    harness.stepFrame(1_026);
    expect(harness.counted).toEqual(['resize-frame:good']);

    harness.hide();
    expect(harness.pendingFrames()).toBe(0);

    harness.setNow(1_300);
    harness.resize();
    harness.rotate();
    expect(harness.pendingFrames()).toBe(0);

    harness.setNow(1_500);
    harness.show();
    harness.stepFrame(1_500);
    expect(harness.counted).toEqual(['resize-frame:good']);
  });

  test('freeze and pagehide cancel active resize timing so resume gaps are not judged bad', () => {
    const harness = resizeHarness();
    cleanups.push(harness.dispose);

    harness.setNow(2_000);
    harness.resize();
    harness.stepFrame(2_010);
    harness.freeze();
    expect(harness.pendingFrames()).toBe(0);

    harness.setNow(2_400);
    harness.resize();
    expect(harness.pendingFrames()).toBe(1);
    harness.stepFrame(2_410);
    expect(harness.pendingFrames()).toBe(1);
    harness.pagehide();
    expect(harness.pendingFrames()).toBe(0);
    expect(harness.counted).toEqual([]);
  });

  test('resumes measuring resize frames after hide cancels a pending frame', () => {
    const harness = resizeHarness();
    cleanups.push(harness.dispose);

    harness.setNow(1_000);
    harness.resize();
    harness.stepFrame(1_010);
    expect(harness.pendingFrames()).toBe(1);

    harness.hide();
    expect(harness.pendingFrames()).toBe(0);

    harness.setNow(5_000);
    harness.show();
    harness.resize();
    expect(harness.pendingFrames()).toBe(1);
    harness.stepFrame(5_010);
    harness.stepFrame(5_026);
    expect(harness.counted).toEqual(['resize-frame:good']);
  });
});

describe('resize frame timing across native foreground lifecycle', () => {
  test('cancels active resize timing and ignores resizes when native lifecycle backgrounds while document stays visible', () => {
    const harness = resizeHarness({ nativeLifecycle: true });
    cleanups.push(harness.dispose);

    harness.setNow(1_000);
    harness.resize();
    harness.stepFrame(1_010);
    expect(harness.pendingFrames()).toBe(1);

    harness.background();
    expect(harness.pendingFrames()).toBe(0);

    harness.setNow(20_000);
    harness.resize();
    harness.rotate();
    expect(harness.pendingFrames()).toBe(0);

    harness.foreground();
    harness.setNow(25_000);
    harness.resize();
    expect(harness.pendingFrames()).toBe(1);
    harness.stepFrame(25_010);
    harness.stepFrame(25_026);
    expect(harness.counted).toEqual(['resize-frame:good']);
  });
});

describe('display cadence evidence for resize frames', () => {
  function burst(gaps: readonly number[]) {
    const harness = resizeHarness();
    cleanups.push(harness.dispose);
    harness.setNow(1_000);
    harness.resize();
    let at = 1_000;
    harness.stepFrame(at);
    for (const gap of gaps) {
      at += gap;
      harness.stepFrame(at);
    }
    harness.stepFrame(2_100);
    return harness;
  }
  const every = (gap: number, frames: number) =>
    Array.from({ length: frames }, () => gap);

  test.each([
    ['30', 33.3, 'bad'],
    ['60', 16.7, 'good'],
    ['90', 11.1, 'good'],
    ['120', 8.3, 'good'],
  ] as const)(
    'a %s Hz display is named and every frame stays judged',
    (cadence, gap, outcome) => {
      const harness = burst(every(gap, 10));
      expect(harness.counted).toEqual(
        Array.from({ length: 10 }, () => `resize-frame:${outcome}`)
      );
      expect(harness.cadences).toEqual([`${cadence}:${outcome}:10`]);
    }
  );

  test('a slow page on a 60 Hz display is not taken for a 30 Hz display', () => {
    const harness = burst([...every(33.4, 12), ...every(16.7, 3)]);
    expect(harness.cadences).toEqual(['60:bad:12', '60:good:3']);
  });

  test('a burst too short to tell says so, and a hidden page still reports it', () => {
    const harness = resizeHarness();
    cleanups.push(harness.dispose);
    harness.setNow(1_000);
    harness.resize();
    harness.stepFrame(1_010);
    harness.stepFrame(1_043);
    harness.hide();
    harness.hide();
    expect(harness.cadences).toEqual(['unknown:bad:1']);
  });
});
