import type { Assert } from '@pkgs/assert-root-shared-ts/assert';
import { hotAssert } from '@pkgs/assert-root-shared-ts/hot-asserts';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { installDomSizeAssertion } from './dom-size-assertion';
import {
  isDocumentVisible,
  PERF_BUDGET_MS,
  monotonicPerfNow as wallNow,
} from './perf-assertions';

type FrameScript = {
  readonly invoker?: string;
  readonly invokerType?: string;
  readonly sourceURL?: string;
  readonly sourceFunctionName?: string;
  readonly sourceCharPosition?: number;
  readonly duration?: number;
  readonly forcedStyleAndLayoutDuration?: number;
};

type BlockingEntry = PerformanceEntry & {
  readonly blockingDuration?: number;
  readonly renderStart?: number;
  readonly styleAndLayoutStart?: number;
  readonly scripts?: readonly FrameScript[];
};

export type LongFrameCallback = (list: {
  getEntries(): readonly PerformanceEntry[];
}) => void;

export type LongFrameObserveInit = PerformanceObserverInit & {
  readonly durationThreshold?: number;
};

export type LongFrameObserverClass = {
  new (
    callback: LongFrameCallback
  ): {
    observe(options?: LongFrameObserveInit): void;
    disconnect(): void;
  };
  readonly supportedEntryTypes?: readonly string[];
};

function rounded(value: number | undefined): number | undefined {
  return value === undefined || !Number.isFinite(value)
    ? undefined
    : Math.round(value);
}

export type LongFrameDetails = {
  readonly entryType: string;
  readonly name: string;
  readonly durationMs: number;
  readonly blockingMs?: number;
  readonly renderMs?: number;
  readonly scripts: readonly {
    readonly invoker: string;
    readonly invokerType: string;
    readonly sourceURL: string;
    readonly sourceFunctionName: string;
    readonly sourceCharPosition?: number;
    readonly durationMs?: number;
    readonly forcedLayoutMs?: number;
  }[];
};

function describeLongFrame(entry: BlockingEntry): LongFrameDetails {
  const end = entry.startTime + entry.duration;
  const renderStart = entry.renderStart ?? 0;
  const blockingMs = rounded(entry.blockingDuration);
  const renderMs = renderStart > 0 ? rounded(end - renderStart) : undefined;
  const scripts = [...(entry.scripts ?? [])]
    .sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))
    .slice(0, 5)
    .map((script) => {
      const durationMs = rounded(script.duration);
      const forcedLayoutMs = rounded(script.forcedStyleAndLayoutDuration);
      return {
        invoker: script.invoker ?? '',
        invokerType: script.invokerType ?? '',
        sourceURL: script.sourceURL ?? '',
        sourceFunctionName: script.sourceFunctionName ?? '',
        ...(script.sourceCharPosition === undefined ||
        script.sourceCharPosition < 0
          ? {}
          : { sourceCharPosition: script.sourceCharPosition }),
        ...(durationMs === undefined ? {} : { durationMs }),
        ...(forcedLayoutMs === undefined ? {} : { forcedLayoutMs }),
      };
    });
  return {
    entryType: entry.entryType,
    name: entry.name,
    durationMs: Math.round(entry.duration),
    ...(blockingMs === undefined ? {} : { blockingMs }),
    ...(renderMs === undefined ? {} : { renderMs }),
    scripts,
  };
}

function longFrameEntryType(
  Observer: LongFrameObserverClass | undefined
): 'long-animation-frame' | 'longtask' | null {
  const supported = Observer?.supportedEntryTypes;
  if (!Array.isArray(supported)) return null;
  if (supported.includes('long-animation-frame')) return 'long-animation-frame';
  if (supported.includes('longtask')) return 'longtask';
  return null;
}

const lagLog = createLogger({ name: 'main-thread-lag', now: wallNow });

export function installLongTaskPerfAssertion(
  isVisible: () => boolean = isDocumentVisible,
  options: {
    readonly Observer?: LongFrameObserverClass | undefined;
    readonly onLag?: (details: LongFrameDetails) => void;
  } = {}
): () => void {
  const check: Assert = hotAssert();
  const Observer =
    'Observer' in options
      ? options.Observer
      : typeof PerformanceObserver === 'undefined'
        ? undefined
        : PerformanceObserver;
  const type = longFrameEntryType(Observer);
  if (!check.isEnabled() || Observer === undefined || type === null) {
    return () => undefined;
  }
  const onLag =
    options.onLag ??
    ((details) => lagLog.warn('Main thread lagged for a frame', details));
  const observer = new Observer((list) => {
    if (!isVisible()) return;
    const assertActive: Assert = hotAssert();
    for (const entry of list.getEntries()) {
      if (entry.duration < PERF_BUDGET_MS.laggingFrame) continue;
      const details = describeLongFrame(entry);
      assertActive.ok(
        entry.duration < PERF_BUDGET_MS.frozenFrame,
        'Main thread froze: a frame blocked it past the performance budget',
        { ...details, budgetMs: PERF_BUDGET_MS.frozenFrame }
      );
      onLag(details);
    }
  });
  observer.observe({ type, buffered: false });
  return () => observer.disconnect();
}

const INTERACTIVE_EVENT_NAMES = new Set([
  'click',
  'pointerdown',
  'pointerup',
  'keydown',
  'keyup',
  'input',
  'mousedown',
  'mouseup',
]);

type EventTimingEntry = PerformanceEntry & {
  readonly processingStart?: number | undefined;
  readonly processingEnd?: number | undefined;
  readonly interactionId?: number | undefined;
  readonly target?: EventTarget | null | undefined;
};

export type SlowInteractionDetails = {
  readonly name: string;
  readonly durationMs: number;
  readonly inputDelayMs: number;
  readonly processingMs: number;
  readonly presentationMs: number;
  readonly target: string;
};

function describeEventTarget(target: EventTarget | null | undefined): string {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return '';
  const testId =
    target.getAttribute('data-testid') ??
    target.closest('[data-testid]')?.getAttribute('data-testid');
  if (testId) return `[data-testid="${testId}"]`;
  const component = target.getAttribute('data-component');
  if (component) return `${target.tagName.toLowerCase()}[${component}]`;
  return target.tagName.toLowerCase();
}

function describeInteraction(entry: EventTimingEntry): SlowInteractionDetails {
  const procStart = entry.processingStart ?? entry.startTime;
  const procEnd = entry.processingEnd ?? procStart;
  const inputDelayMs = Math.round(Math.max(0, procStart - entry.startTime));
  const processingMs = Math.round(Math.max(0, procEnd - procStart));
  const presentationMs = Math.round(
    Math.max(0, entry.duration - (procEnd - entry.startTime))
  );
  return {
    name: entry.name,
    durationMs: Math.round(entry.duration),
    inputDelayMs,
    processingMs,
    presentationMs,
    target: describeEventTarget(entry.target),
  };
}

function readOptionalNumber(entry: object, key: string): number | undefined {
  if (!(key in entry)) return undefined;
  const value: unknown = Reflect.get(entry, key);
  return typeof value === 'number' ? value : undefined;
}

function readOptionalTarget(entry: object): EventTarget | null | undefined {
  if (!('target' in entry)) return undefined;
  const value: unknown = Reflect.get(entry, 'target');
  if (value === null || value === undefined) return value;
  return typeof EventTarget !== 'undefined' && value instanceof EventTarget
    ? value
    : undefined;
}

function toEventTimingEntry(entry: PerformanceEntry): EventTimingEntry {
  return {
    name: entry.name,
    entryType: entry.entryType,
    startTime: entry.startTime,
    duration: entry.duration,
    toJSON: () => {
      const json: unknown = entry.toJSON();
      return json;
    },
    processingStart: readOptionalNumber(entry, 'processingStart'),
    processingEnd: readOptionalNumber(entry, 'processingEnd'),
    interactionId: readOptionalNumber(entry, 'interactionId'),
    target: readOptionalTarget(entry),
  };
}

export function installInteractionPerfAssertion(
  isVisible: () => boolean = isDocumentVisible,
  options: {
    readonly Observer?: LongFrameObserverClass | undefined;
    readonly onLag?: (details: SlowInteractionDetails) => void;
  } = {}
): () => void {
  const check: Assert = hotAssert();
  const Observer =
    'Observer' in options
      ? options.Observer
      : typeof PerformanceObserver === 'undefined'
        ? undefined
        : PerformanceObserver;
  const supported = Observer?.supportedEntryTypes;
  if (
    !check.isEnabled() ||
    Observer === undefined ||
    !Array.isArray(supported) ||
    !supported.includes('event')
  ) {
    return () => undefined;
  }
  const onLag =
    options.onLag ??
    ((details) => lagLog.warn('User interaction lagged', details));
  const observer = new Observer((list) => {
    if (!isVisible()) return;
    const assertActive: Assert = hotAssert();
    for (const raw of list.getEntries()) {
      const entry = toEventTimingEntry(raw);
      if (
        !(
          (entry.interactionId !== undefined && entry.interactionId > 0) ||
          INTERACTIVE_EVENT_NAMES.has(entry.name)
        ) ||
        entry.duration < PERF_BUDGET_MS.laggingInteraction
      ) {
        continue;
      }
      const details = describeInteraction(entry);
      assertActive.ok(
        entry.duration < PERF_BUDGET_MS.frozenInteraction,
        'User interaction froze: input-to-paint exceeded the performance budget',
        { ...details, budgetMs: PERF_BUDGET_MS.frozenInteraction }
      );
      onLag(details);
    }
  });
  const observeInit: LongFrameObserveInit = {
    type: 'event',
    durationThreshold: PERF_BUDGET_MS.laggingInteraction,
    buffered: false,
  };
  observer.observe(observeInit);
  return () => observer.disconnect();
}

export function installDevPerfGuards(
  timers: Pick<Timers, 'setInterval' | 'clearInterval'>
): () => void {
  const stopFrames = installLongTaskPerfAssertion();
  const stopInteractions = installInteractionPerfAssertion();
  const stopDom = installDomSizeAssertion(timers);
  return () => {
    stopFrames();
    stopInteractions();
    stopDom();
  };
}
