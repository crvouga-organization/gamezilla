// @io-wall-ok clock timers dynamic

import { assert } from '@platform/assert-shared/singleton';
import type { VisibilityPort } from '@platform/clock-client/solid';
import { frameCadence } from '@platform/clock-shared/frame-cadence';
import type { Timers } from '@platform/clock-shared/types';
import { wallClock } from '@platform/clock-shared/wall';
import { createLogger, type Logger } from '@platform/logger-shared/logger';
import { recordWebVital } from '@platform/observability-shared/web-vital';
import type {
  PerfListener,
  PerfSampler,
  PerfSnapshot,
} from '@product/app-root-shared/types';
import {
  createNoopPerfSampler,
  EMPTY_PERF_SNAPSHOT,
} from '@product/app-root-shared/types';
import { onCLS, onINP, onLCP } from 'web-vitals/attribution';

const FROZEN_FRAME_MS = 700;
const EMIT_INTERVAL_MS = 1000;

type MutableSnapshot = {
  -readonly [K in keyof PerfSnapshot]: PerfSnapshot[K];
};

type FrameBucket = {
  frames: number;
  slowFrames: number;
  frozenFrames: number;
  elapsedMs: number;
  lastTs: number | null;
  missed: (gap: number) => number;
};

type FrameScheduler = {
  readonly requestAnimationFrame: (cb: (ts: number) => void) => number;
  readonly cancelAnimationFrame: (id: number) => void;
};

function readFrameScheduler(): FrameScheduler | null {
  const g = globalThis;
  if (
    typeof g.requestAnimationFrame !== 'function' ||
    typeof g.cancelAnimationFrame !== 'function'
  ) {
    return null;
  }
  return {
    requestAnimationFrame: g.requestAnimationFrame.bind(globalThis),
    cancelAnimationFrame: g.cancelAnimationFrame.bind(globalThis),
  };
}

function readHeapMb(): number | null {
  const memory: unknown = Reflect.get(globalThis.performance, 'memory');
  if (
    typeof memory !== 'object' ||
    memory === null ||
    !('usedJSHeapSize' in memory)
  ) {
    return null;
  }
  const used = memory.usedJSHeapSize;
  if (typeof used !== 'number' || !Number.isFinite(used)) return null;
  return Math.round((used / (1024 * 1024)) * 10) / 10;
}

function createFrameBucket(): FrameBucket {
  return {
    frames: 0,
    slowFrames: 0,
    frozenFrames: 0,
    elapsedMs: 0,
    lastTs: null,
    missed: frameCadence(),
  };
}

function resetBucket(bucket: FrameBucket): void {
  bucket.frames = 0;
  bucket.slowFrames = 0;
  bucket.frozenFrames = 0;
  bucket.elapsedMs = 0;
  bucket.lastTs = null;
  bucket.missed = frameCadence();
}

function countFrame(bucket: FrameBucket, ts: number): void {
  if (!Number.isFinite(ts)) return;
  if (bucket.lastTs === null) {
    bucket.lastTs = ts;
    return;
  }
  const delta = ts - bucket.lastTs;
  if (delta <= 0) return;
  bucket.frames += 1;
  bucket.elapsedMs += delta;
  if (delta > FROZEN_FRAME_MS) {
    bucket.slowFrames += 1;
    bucket.frozenFrames += 1;
  } else if (bucket.missed(delta) > 0) {
    bucket.slowFrames += 1;
  }
  bucket.lastTs = ts;
}

function flushBucket(bucket: FrameBucket, snap: MutableSnapshot): void {
  if (bucket.frames > 0 && bucket.elapsedMs > 0) {
    const secs = bucket.elapsedMs / 1000;
    assert.positive(secs, 'perf bucket elapsed seconds must be positive');
    assert.positive(
      bucket.frames,
      'perf bucket frame sample count must be positive'
    );
    snap.fps = Math.round(bucket.frames / secs);
    snap.slowFramePct =
      Math.round((bucket.slowFrames / bucket.frames) * 1000) / 10;
    snap.frozenFramePct =
      Math.round((bucket.frozenFrames / bucket.frames) * 1000) / 10;
  } else {
    snap.fps = 0;
  }
  bucket.frames = 0;
  bucket.slowFrames = 0;
  bucket.frozenFrames = 0;
  bucket.elapsedMs = 0;
  snap.heapMb = readHeapMb();
}

function attachWebVitals(snap: MutableSnapshot, logger: Logger): void {
  try {
    onINP(
      (metric) => {
        snap.inpMs = Math.round(metric.value);
        const attr = metric.attribution;
        snap.inpTarget =
          typeof attr.interactionTarget === 'string'
            ? attr.interactionTarget
            : null;
        const longest = attr.longestScript;
        if (longest?.entry) {
          const name =
            longest.entry.sourceFunctionName ||
            longest.entry.sourceURL ||
            'unknown';
          snap.longestScript = `${name} (${Math.round(longest.entry.duration)}ms)`;
        } else {
          snap.longestScript = null;
        }
      },
      { reportAllChanges: true }
    );
    onLCP((metric) => {
      snap.lcpMs = Math.round(metric.value);
    });
    onCLS((metric) => {
      snap.cls = metric.value;
    });
  } catch (error) {
    logger.warn('web vitals unavailable', { error: String(error) });
  }
}

function attachLongTasks(snap: MutableSnapshot): PerformanceObserver | null {
  if (typeof PerformanceObserver === 'undefined') return null;
  try {
    const obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        snap.longTaskCount += 1;
        snap.maxLongTaskMs = Math.max(
          snap.maxLongTaskMs,
          Math.round(entry.duration)
        );
      }
    });
    obs.observe({ type: 'longtask', buffered: true });
    return obs;
  } catch {
    return null;
  }
}

class WallPerfSampler implements PerfSampler {
  private readonly listeners = new Set<PerfListener>();
  private readonly frameCallback: (ts: number) => void;
  private readonly snap: MutableSnapshot = { ...EMPTY_PERF_SNAPSHOT };
  private readonly bucket: FrameBucket = createFrameBucket();
  private running = false;
  private rafId = 0;
  private emitTimer: unknown = null;
  private longTaskObs: PerformanceObserver | null = null;
  private stopVisibility: (() => void) | null = null;
  private vitalsAttached = false;

  constructor(
    private readonly timers: Timers,
    private readonly frames: FrameScheduler,
    private readonly logger: Logger,
    private readonly visibility: VisibilityPort | null = null
  ) {
    assert.defined(timers, 'WallPerfSampler requires timers');
    assert.defined(frames, 'WallPerfSampler requires frame scheduler');
    assert.defined(logger, 'WallPerfSampler requires logger');
    this.frameCallback = (ts) => this.onFrame(ts);
  }

  readonly start = (): void => {
    if (this.running) return;
    this.running = true;
    resetBucket(this.bucket);
    this.stopVisibility =
      this.visibility?.subscribe(() => {
        this.bucket.lastTs = null;
      }) ?? null;
    if (!this.vitalsAttached) {
      attachWebVitals(this.snap, this.logger);
      this.vitalsAttached = true;
    }
    this.longTaskObs = attachLongTasks(this.snap);
    this.rafId = this.frames.requestAnimationFrame(this.frameCallback);
    this.emitTimer = this.timers.setInterval(this.tick, EMIT_INTERVAL_MS);
  };

  readonly stop = (): void => {
    this.running = false;
    this.stopVisibility?.();
    this.stopVisibility = null;
    if (this.rafId !== 0) {
      this.frames.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.emitTimer !== null) {
      this.timers.clearInterval(this.emitTimer);
      this.emitTimer = null;
    }
    this.longTaskObs?.disconnect();
    this.longTaskObs = null;
  };

  readonly getSnapshot = (): PerfSnapshot => ({ ...this.snap });

  readonly subscribe = (listener: PerfListener): (() => void) => {
    this.listeners.add(listener);
    listener({ ...this.snap });
    return () => {
      this.listeners.delete(listener);
    };
  };

  private readonly onFrame = (ts: number): void => {
    if (!this.running) return;
    if (this.visibility?.isVisible() === false) {
      this.bucket.lastTs = null;
    } else {
      countFrame(this.bucket, ts);
    }
    this.rafId = this.frames.requestAnimationFrame(this.frameCallback);
  };

  private readonly tick = (): void => {
    if (!this.running) return;
    flushBucket(this.bucket, this.snap);
    const next: PerfSnapshot = { ...this.snap };
    for (const listener of this.listeners) listener(next);
  };
}

export function createWallPerfSampler(args: {
  readonly timers: Timers;
  readonly frames?: FrameScheduler;
  readonly visibility?: VisibilityPort | undefined;
}): PerfSampler {
  const frames = args.frames ?? readFrameScheduler();
  if (frames === null) return createNoopPerfSampler();
  const logger = createLogger({ name: 'perf', now: wallClock.now });
  return new WallPerfSampler(args.timers, frames, logger, args.visibility);
}

export function installBrowserPerformanceTelemetry(
  now: () => number,
  onLayoutShift: (cumulative: number) => void = () => undefined
): () => void {
  const logger = createLogger({ name: 'perf', now });
  let active = true;
  const emit = (
    name: 'inp' | 'lcp' | 'cls',
    metric: { id: string; value: number }
  ) => {
    if (active)
      recordWebVital({ name, id: metric.id, value: metric.value }, now);
  };
  try {
    onINP((metric) => emit('inp', metric));
    onLCP((metric) => emit('lcp', metric));
    onCLS((metric) => emit('cls', metric));
    onCLS((metric) => onLayoutShift(metric.value), { reportAllChanges: true });
  } catch (error) {
    logger.warn('web vitals unavailable', { error: String(error) });
  }
  return () => {
    active = false;
  };
}
