import {
  type ExperienceOsFamily,
  recordExperience,
} from '@pkgs/observability-root-shared-ts/experience-metrics';
import type { SyncCohort } from '@pkgs/observability-root-shared-ts/metric-contract';
import {
  type BrowserWindow,
  type ForegroundPort,
  type IntervalTimers,
  installIdleExperience,
  installResizeExperience,
} from './experience-frames';
import { installLaunchExperience } from './experience-launch';
import {
  type InputsToPaint,
  installInputsToPaint,
  type PaintSchedulers,
} from './experience-paint';
import {
  INPUT_DURATION_THRESHOLD_MS,
  osFamilyOf,
  unreportedInputs,
} from './experience-rules';
import { RECORDED_INTERACTION_TYPES } from './interaction-timing';

function readDeviceOs(window: BrowserWindow): ExperienceOsFamily {
  const navigator = window.navigator;
  return osFamilyOf({
    platform: platformOf(Reflect.get(navigator, 'userAgentData')),
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
  });
}

type AutomatableWindow = {
  readonly navigator: { readonly webdriver?: boolean };
  readonly document: { readonly visibilityState: string };
};

function drivenByAutomation(
  window: Pick<AutomatableWindow, 'navigator'>
): boolean {
  return window.navigator.webdriver === true;
}

export function personDeviceOs(
  window: BrowserWindow
): ExperienceOsFamily | undefined {
  if (drivenByAutomation(window)) return undefined;
  return readDeviceOs(window);
}

export function browserSyncCohort(window: AutomatableWindow): SyncCohort {
  if (drivenByAutomation(window)) return 'synthetic';
  return window.document.visibilityState === 'visible'
    ? 'foreground'
    : 'background';
}

function platformOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('platform' in data))
    return undefined;
  return typeof data.platform === 'string' ? data.platform : undefined;
}

export function browserPaintSchedulers(window: BrowserWindow): PaintSchedulers {
  return {
    frame: (run) => {
      window.requestAnimationFrame(() => run());
    },
    task: (run) => {
      window.setTimeout(run, 0);
    },
  };
}

const layoutShifts = createLayoutShiftTally();

export function noteLayoutShift(value: number): void {
  if (Number.isFinite(value)) layoutShifts.set(value);
}

function createLayoutShiftTally() {
  let value = 0;
  return {
    set(next: number): void {
      value = next;
    },
    reset(): void {
      value = 0;
    },
    current: (): number => value,
  };
}

function supports(window: BrowserWindow, type: string): boolean {
  return (
    window.PerformanceObserver?.supportedEntryTypes?.includes(type) === true
  );
}

type EventCounts = {
  forEach(run: (count: number, type: string) => void): void;
};

function isEventCounts(value: unknown): value is EventCounts {
  return (
    typeof value === 'object' &&
    value !== null &&
    'forEach' in value &&
    typeof value.forEach === 'function'
  );
}

function dispatchedInputs(window: BrowserWindow): Map<string, number> | null {
  const counts: unknown = Reflect.get(window.performance, 'eventCounts');
  if (!isEventCounts(counts)) return null;
  const types = new Set<string>(RECORDED_INTERACTION_TYPES);
  const dispatched = new Map<string, number>();
  counts.forEach((count, type) => {
    if (types.has(type)) dispatched.set(type, count);
  });
  return dispatched;
}

const QUICK_INPUT_COUNT_MS = 5_000;

function observeInputs(window: BrowserWindow, timers: IntervalTimers) {
  const baseline = dispatchedInputs(window);
  if (baseline === null || !supports(window, 'event')) return null;
  const reported = new Map<string, number>();
  const take = (entries: readonly PerformanceEntry[]): void => {
    for (const entry of entries) {
      if (!RECORDED_INTERACTION_TYPES.some((type) => type === entry.name))
        continue;
      reported.set(entry.name, (reported.get(entry.name) ?? 0) + 1);
      recordExperience('input', entry.duration);
    }
  };
  const observer = new window.PerformanceObserver((list) =>
    take(list.getEntries())
  );
  const options = {
    type: 'event',
    durationThreshold: INPUT_DURATION_THRESHOLD_MS,
  };
  observer.observe(options);
  let counted = 0;
  let paintedByNow = baseline;
  const countFast = (dispatched: ReadonlyMap<string, number>): void => {
    take(observer.takeRecords());
    const fast = unreportedInputs(dispatched, baseline, reported) - counted;
    for (let index = 0; index < fast; index++)
      recordExperience('input', INPUT_DURATION_THRESHOLD_MS);
    counted += Math.max(0, fast);
  };
  const timer = timers.setInterval(() => {
    countFast(paintedByNow);
    paintedByNow = dispatchedInputs(window) ?? paintedByNow;
  }, QUICK_INPUT_COUNT_MS);
  return {
    tally(): void {
      countFast(dispatchedInputs(window) ?? paintedByNow);
    },
    release: () => {
      timers.clearInterval(timer);
      observer.disconnect();
    },
  };
}

function benign(event: Event): boolean {
  return (
    'message' in event &&
    typeof event.message === 'string' &&
    event.message.startsWith('ResizeObserver loop')
  );
}

function observeInputsToPaint(args: {
  readonly window: BrowserWindow;
  readonly paint: PaintSchedulers;
  readonly now: () => number;
  readonly foreground?: ForegroundPort | undefined;
  readonly beforePostPaint?: ((run: () => void) => () => void) | undefined;
}): InputsToPaint | null {
  if (supports(args.window, 'event')) return null;
  const painted = installInputsToPaint({
    source: args.window,
    paint: args.paint,
    now: args.now,
    record: (ms) => recordExperience('input', ms),
    isHidden: () =>
      args.window.document.visibilityState === 'hidden' ||
      args.foreground?.isForeground() === false,
  });
  const unbindBeforePostPaint = args.beforePostPaint?.(painted.flushPainted);
  return {
    hidden: painted.hidden,
    flushPainted: painted.flushPainted,
    release: () => {
      unbindBeforePostPaint?.();
      painted.release();
    },
  };
}

function createVisit(window: BrowserWindow) {
  let open = true;
  let failed = false;
  let crashRecorded = false;
  let layoutCounted = false;
  const layoutMeasured = supports(window, 'layout-shift');
  return {
    failed: (): boolean => {
      failed = true;
      if (!open || crashRecorded) return false;
      crashRecorded = true;
      recordExperience('session', false);
      return true;
    },
    begin: (newPage: boolean) => {
      open = true;
      failed = false;
      crashRecorded = false;
      if (newPage) {
        layoutCounted = false;
        layoutShifts.reset();
      }
    },
    end: (): boolean => {
      if (!open) return false;
      open = false;
      if (!crashRecorded) recordExperience('session', !failed);
      if (layoutMeasured && !layoutCounted) {
        layoutCounted = true;
        recordExperience('layout-shift', layoutShifts.current());
      }
      return true;
    },
  };
}

function bindDeviceListeners(
  window: BrowserWindow,
  handlers: {
    readonly visibility: () => void;
    readonly ended: () => void;
    readonly blurred: () => void;
    readonly shown: (event: PageTransitionEvent) => void;
    readonly failed: (event: Event) => void;
  }
): () => void {
  const { document } = window;
  document.addEventListener('visibilitychange', handlers.visibility);
  document.addEventListener('freeze', handlers.ended);
  window.addEventListener('blur', handlers.blurred);
  window.addEventListener('pagehide', handlers.ended, true);
  window.addEventListener('pageshow', handlers.shown);
  window.addEventListener('error', handlers.failed);
  window.addEventListener('unhandledrejection', handlers.failed);
  window.addEventListener('vite:preloadError', handlers.failed);
  document.addEventListener('product-crash', handlers.failed);
  return () => {
    document.removeEventListener('visibilitychange', handlers.visibility);
    document.removeEventListener('freeze', handlers.ended);
    window.removeEventListener('blur', handlers.blurred);
    window.removeEventListener('pagehide', handlers.ended, true);
    window.removeEventListener('pageshow', handlers.shown);
    window.removeEventListener('error', handlers.failed);
    window.removeEventListener('unhandledrejection', handlers.failed);
    window.removeEventListener('vite:preloadError', handlers.failed);
    document.removeEventListener('product-crash', handlers.failed);
  };
}

export function installDeviceExperience(args: {
  readonly window: BrowserWindow;
  readonly now: () => number;
  readonly timers: IntervalTimers;
  readonly paint: PaintSchedulers;
  readonly send: () => void;
  readonly initialFailed?: boolean | undefined;
  readonly foreground?: ForegroundPort | undefined;
  readonly beforePostPaint?: ((run: () => void) => () => void) | undefined;
}): () => void {
  const { window } = args;
  const document = window.document;
  const launch = installLaunchExperience({ window, now: args.now });
  const inputs = observeInputs(window, args.timers);
  const paintedInputs = observeInputsToPaint(args);
  const visit = createVisit(window);
  if (args.initialFailed === true && visit.failed()) args.send();
  const ended = (): void => {
    paintedInputs?.hidden();
    if (!visit.end()) return;
    launch.ended();
    inputs?.tally();
  };
  const blurred = (): void => {
    paintedInputs?.hidden();
  };
  const visibility = (): void => {
    if (document.visibilityState === 'hidden') ended();
    else visit.begin(false);
  };
  const shown = (event: PageTransitionEvent): void => {
    if (!event.persisted) return;
    visit.begin(true);
    launch.restored(event.timeStamp);
  };
  const failed = (event: Event): void => {
    if (!benign(event) && visit.failed()) args.send();
  };
  const unbind = bindDeviceListeners(window, {
    visibility,
    ended,
    blurred,
    shown,
    failed,
  });
  const unbindForeground = args.foreground?.onBackground(blurred);
  const releaseIdle = installIdleExperience({ ...args });
  const releaseResize = installResizeExperience({ ...args });
  return () => {
    releaseIdle();
    releaseResize();
    inputs?.release();
    paintedInputs?.release();
    launch.release();
    unbindForeground?.();
    unbind();
  };
}
