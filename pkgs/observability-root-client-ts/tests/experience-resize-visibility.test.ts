import { afterEach, describe, expect, test } from 'bun:test';
import {
  type BrowserWindow,
  installResizeExperience,
} from '@pkgs/observability-root-client-ts/experience-frames';
import {
  createExperienceRecorder,
  installExperience,
} from '@pkgs/observability-root-shared-ts/experience-metrics';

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
  const document = { ...docEvents, visibilityState: 'visible' };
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

function resizeHarness() {
  const fake = createFakeResizeWindow();
  let now = 0;
  const counted: string[] = [];
  const disposeExperience = installExperience(
    createExperienceRecorder({
      os: 'ios',
      now: () => now,
      metric: (_value, dimensions) => {
        counted.push(
          `${dimensions['app.experience.target']}:${dimensions['app.outcome']}`
        );
        return true;
      },
    })
  );
  const disposeResize = installResizeExperience({
    window: fake.window,
    now: () => now,
  });
  return {
    counted,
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
    harness.stepFrame(2_410);
    harness.pagehide();
    expect(harness.pendingFrames()).toBe(0);
    expect(harness.counted).toEqual([]);
  });
});
