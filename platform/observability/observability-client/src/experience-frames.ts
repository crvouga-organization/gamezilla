import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import {
  recordExperience,
  recordResizeBurst,
} from '@platform/observability-shared/experience-metrics';
import {
  busyShare,
  createHeartbeat,
  createIdleWatch,
  createOnScreenMinutes,
  createResizeBurst,
  createResizeFrames,
} from './experience-rules';

const IDLE_CHECK_MS = 10_000;
const HEARTBEAT_MS = 50;
const LONG_FRAME_KEEP_MS = 180_000;
const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

export type BrowserWindow = Window & typeof globalThis;

export type IntervalTimers = {
  readonly setInterval: (run: () => void, ms: number) => unknown;
  readonly clearInterval: (handle: unknown) => void;
};

export type ForegroundPort = {
  readonly isForeground: () => boolean;
  readonly onBackground: (run: () => void) => () => void;
};

type Span = { readonly startTime: number; readonly duration: number };

function observeLongFrames(
  window: BrowserWindow,
  seen: (span: Span) => void
): PerformanceObserver | null {
  const Observer = window.PerformanceObserver;
  if (typeof Observer !== 'function') return null;
  const supported = Observer.supportedEntryTypes ?? [];
  const type = ['long-animation-frame', 'longtask'].find((name) =>
    supported.includes(name)
  );
  if (type === undefined) return null;
  try {
    const observer = new Observer((list) => {
      for (const entry of list.getEntries()) seen(entry);
    });
    observer.observe({ type, buffered: true });
    return observer;
  } catch {
    return null;
  }
}

type MemoryPerformance = Performance & {
  measureUserAgentSpecificMemory(): Promise<{ readonly bytes: number }>;
};

function hasUserAgentMemory(
  performance: Performance
): performance is MemoryPerformance {
  return (
    typeof Reflect.get(performance, 'measureUserAgentSpecificMemory') ===
    'function'
  );
}

function usedHeapBytes(performance: Performance): number | undefined {
  const memory: unknown = Reflect.get(performance, 'memory');
  if (typeof memory !== 'object' || memory === null) return undefined;
  if (!('usedJSHeapSize' in memory)) return undefined;
  const used = memory.usedJSHeapSize;
  return typeof used === 'number' && Number.isFinite(used) ? used : undefined;
}

function readMemory(
  window: BrowserWindow,
  record: (bytes: number) => void
): void {
  const { performance } = window;
  if (window.crossOriginIsolated && hasUserAgentMemory(performance)) {
    void performance.measureUserAgentSpecificMemory().then(
      (result) => record(result.bytes),
      () => undefined
    );
    return;
  }
  const used = usedHeapBytes(performance);
  if (used !== undefined) record(used);
}

function recordIdleMemory(window: BrowserWindow, send: () => void): void {
  readMemory(window, (bytes) => {
    recordExperience('idle-memory', bytes);
    send();
  });
}

function createBusyHeartbeat(
  args: { readonly now: () => number; readonly timers: IntervalTimers },
  seen: (span: Span) => void
) {
  const heartbeat = createHeartbeat(HEARTBEAT_MS);
  let interval: unknown = null;
  const stop = (): void => {
    if (interval !== null) args.timers.clearInterval(interval);
    interval = null;
    heartbeat.stop();
  };
  return {
    shown(): void {
      if (interval !== null) return;
      heartbeat.beat(args.now());
      interval = args.timers.setInterval(() => {
        const span = heartbeat.beat(args.now());
        if (span !== null) seen(span);
      }, HEARTBEAT_MS);
    },
    hidden: stop,
  };
}

export function installIdleExperience(args: {
  readonly window: BrowserWindow;
  readonly now: () => number;
  readonly timers: IntervalTimers;
  readonly send: () => void;
}): () => void {
  const { window } = args;
  const idle = createIdleWatch();
  const onScreen = createOnScreenMinutes();
  let frames: Span[] = [];
  const seen = (span: Span): void => {
    frames.push(span);
    onScreen.frame(span.duration);
  };
  const observer = observeLongFrames(window, seen);
  const heartbeat = observer === null ? createBusyHeartbeat(args, seen) : null;
  const recordMinute = (longest: number | null): void => {
    if (longest !== null) recordExperience('on-screen-minute', longest);
  };
  const check = (): void => {
    const at = args.now();
    recordMinute(onScreen.due(at));
    const due = idle.due(at);
    for (const [start, end] of due.minutes)
      recordExperience('idle-busy', busyShare(frames, start, end));
    frames = frames.filter(
      (span) => span.startTime + span.duration > at - LONG_FRAME_KEEP_MS
    );
    if (due.memory) recordIdleMemory(window, args.send);
  };
  const active = (): void => idle.active(args.now());
  const page = webPageLifecycle(window.document);
  const visibility = (): void => {
    if (page.isHidden()) {
      idle.hidden(args.now());
      heartbeat?.hidden();
      recordMinute(onScreen.hidden(args.now()));
    } else {
      check();
      active();
      heartbeat?.shown();
      onScreen.shown(args.now());
    }
  };
  const options = { capture: true, passive: true } as const;
  for (const type of ACTIVITY) window.addEventListener(type, active, options);
  const stopListening = page.onVisibility(visibility);
  visibility();
  const interval = args.timers.setInterval(check, IDLE_CHECK_MS);
  return () => {
    args.timers.clearInterval(interval);
    observer?.disconnect();
    heartbeat?.hidden();
    for (const type of ACTIVITY)
      window.removeEventListener(type, active, options);
    stopListening();
  };
}

export function installResizeExperience(args: {
  readonly window: BrowserWindow;
  readonly now: () => number;
  readonly foreground?: ForegroundPort | undefined;
}): () => void {
  const { window } = args;
  const frames = createResizeFrames();
  const page = webPageLifecycle(window.document);
  const isHidden = (): boolean =>
    page.isHidden() || args.foreground?.isForeground() === false;
  const drawing = createResizeDrawing(window, frames, isHidden);
  const resized = (): void => {
    if (isHidden()) return;
    frames.resized(args.now());
    drawing.schedule();
  };
  const hidden = (): void => {
    drawing.cancel();
    frames.reset();
  };
  const orientation = window.screen?.orientation;
  const unbindForeground = args.foreground?.onBackground(hidden);
  window.addEventListener('resize', resized);
  orientation?.addEventListener('change', resized);
  const stopListening = [
    page.onVisibility((isHiddenNow) => {
      if (isHiddenNow) hidden();
    }),
    page.onFreeze(hidden),
    page.onLeave(hidden, { first: true }),
  ];
  return () => {
    drawing.cancel();
    unbindForeground?.();
    window.removeEventListener('resize', resized);
    orientation?.removeEventListener('change', resized);
    for (const stop of stopListening) stop();
  };
}

type ResizeFrames = ReturnType<typeof createResizeFrames>;

function createResizeDrawing(
  window: BrowserWindow,
  frames: ResizeFrames,
  isHidden: () => boolean
) {
  let handle: number | null = null;
  const burst = createResizeBurst();
  const settle = (): void => {
    const settled = burst.take();
    if (settled !== null) recordResizeBurst(settled);
  };
  const pump: { draw(at: number): void } = {
    draw: (at) => {
      handle = null;
      if (isHidden()) {
        frames.reset();
        settle();
        return;
      }
      const spacing = frames.frame(at);
      if (spacing !== null) {
        recordExperience('resize-frame', spacing);
        burst.frame(spacing);
      }
      if (frames.active(at)) handle = window.requestAnimationFrame(pump.draw);
      else settle();
    },
  };
  return {
    schedule: (): void => {
      handle ??= window.requestAnimationFrame(pump.draw);
    },
    cancel: (): void => {
      settle();
      if (handle === null) return;
      window.cancelAnimationFrame(handle);
      handle = null;
    },
  };
}
