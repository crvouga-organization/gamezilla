import { assert } from '@platform/assert-shared/singleton';
import {
  type DisplayCadence,
  type ExperienceOsFamily,
  type ExperienceStage,
  type Outcome,
  type ResizeBurst,
  resizeFrameOutcomes,
} from '@platform/observability-shared/experience-metrics';

export type RequestResult =
  | { readonly kind: 'response'; readonly status: number }
  | { readonly kind: 'failed'; readonly aborted: boolean };

export function requestOutcome(
  result: RequestResult,
  online: boolean
): boolean | null {
  if (result.kind === 'response') return result.status < 500;
  if (result.aborted || !online) return null;
  return false;
}

export function createScreenTiming(now: () => number) {
  const visited = new Set<string>();
  let leftAt: number | null = null;
  let shown: string | null = null;
  return {
    leaving(): void {
      leftAt = now();
    },
    hidden(): void {
      leftAt = null;
    },
    arrived(
      key: string
    ): { readonly stage: ExperienceStage; readonly ms: number } | null {
      const started = leftAt;
      leftAt = null;
      const previous = shown;
      shown = key;
      const returning = visited.has(key);
      visited.add(key);
      if (previous === null || previous === key || started === null)
        return null;
      return {
        stage: returning ? 'screen-return' : 'screen-open',
        ms: Math.max(0, now() - started),
      };
    },
  };
}

export type LoadedResource = {
  readonly name: string;
  readonly initiatorType: string;
  readonly startTime: number;
  readonly decodedBodySize: number;
};

const CODE_EXTENSION = /\.(m?js|css)(?:$|\?)/;
const DATA_INITIATORS = new Set(['fetch', 'xmlhttprequest', 'beacon']);

export function startupCodeBytes(
  entries: readonly LoadedResource[] | null,
  origin: string,
  usableAtMs: number
): number | null {
  if (entries === null || entries.length === 0) return null;
  let total = 0;
  for (const entry of entries) {
    if (entry.startTime > usableAtMs) continue;
    if (!entry.name.startsWith(`${origin}/`)) continue;
    const path = entry.name.slice(origin.length).split('#')[0] ?? '';
    if (DATA_INITIATORS.has(entry.initiatorType)) continue;
    if (!CODE_EXTENSION.test(path)) continue;
    if (Number.isFinite(entry.decodedBodySize))
      total += Math.max(0, entry.decodedBodySize);
  }
  return total;
}

export function launchStage(args: {
  readonly restored: boolean;
  readonly openedBefore: boolean;
}): 'cold-launch' | 'relaunch' {
  return args.restored || args.openedBefore ? 'relaunch' : 'cold-launch';
}

type DeviceIdentity = {
  readonly platform?: string | undefined;
  readonly userAgent: string;
  readonly maxTouchPoints: number;
};

export function osFamilyOf(device: DeviceIdentity): ExperienceOsFamily {
  const named =
    device.platform !== undefined && device.platform.length > 0
      ? device.platform
      : device.userAgent;
  if (/android/i.test(named)) return 'android';
  if (/iphone|ipad|ipod|^ios$/i.test(named)) return 'ios';
  if (/mac/i.test(named) && device.maxTouchPoints > 1) return 'ios';
  return 'desktop';
}

export function busyShare(
  spans: readonly { readonly startTime: number; readonly duration: number }[],
  startMs: number,
  endMs: number
): number {
  const length = endMs - startMs;
  if (!(length > 0)) return 0;
  const clipped = spans
    .map((span) => [
      Math.max(startMs, span.startTime),
      Math.min(endMs, span.startTime + span.duration),
    ])
    .filter(([from = 0, to = 0]) => to > from)
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  let busy = 0;
  let reached = startMs;
  for (const [from = 0, to = 0] of clipped) {
    const begin = Math.max(from, reached);
    if (to > begin) busy += to - begin;
    reached = Math.max(reached, to);
  }
  return Math.min(1, busy / length);
}

export function createResizeFrames(windowMs = 1_000) {
  let until = Number.NEGATIVE_INFINITY;
  let previous: number | null = null;
  return {
    resized(atMs: number): void {
      if (atMs > until) previous = null;
      until = atMs + windowMs;
    },
    reset(): void {
      until = Number.NEGATIVE_INFINITY;
      previous = null;
    },
    active(atMs: number): boolean {
      return atMs <= until;
    },
    frame(atMs: number): number | null {
      if (atMs > until) {
        previous = null;
        return null;
      }
      const last = previous;
      previous = atMs;
      return last === null ? null : Math.max(0, atMs - last);
    },
  };
}

const CADENCE_FRAMES = 6;

function cadenceOf(gapMs: number): DisplayCadence {
  if (gapMs < 9.8) return '120';
  if (gapMs < 13.5) return '90';
  return gapMs < 25 ? '60' : '30';
}

export function createResizeBurst() {
  let shortest: number[] = [];
  let frames = new Map<Outcome, number>();
  let count = 0;
  return {
    frame(spacingMs: number): void {
      for (const outcome of resizeFrameOutcomes(spacingMs))
        frames.set(outcome, (frames.get(outcome) ?? 0) + 1);
      count++;
      shortest = [...shortest, spacingMs].sort((a, b) => a - b).slice(0, 3);
    },
    take(): ResizeBurst | null {
      const gap = shortest[2];
      if (count === 0) return null;
      const burst: ResizeBurst = {
        cadence:
          gap === undefined || count < CADENCE_FRAMES
            ? 'unknown'
            : cadenceOf(gap),
        frames,
      };
      shortest = [];
      frames = new Map();
      count = 0;
      return burst;
    },
  };
}

export const INPUT_DURATION_THRESHOLD_MS = 16;

export function unreportedInputs(
  dispatched: ReadonlyMap<string, number>,
  baseline: ReadonlyMap<string, number>,
  reported: ReadonlyMap<string, number>
): number {
  let missing = 0;
  for (const [type, count] of dispatched) {
    const since = count - (baseline.get(type) ?? 0);
    missing += Math.max(0, since - (reported.get(type) ?? 0));
  }
  return missing;
}

const LONG_TASK_MS = 50;

export function createHeartbeat(periodMs = 50) {
  let previous: number | null = null;
  return {
    stop(): void {
      previous = null;
    },
    beat(
      atMs: number
    ): { readonly startTime: number; readonly duration: number } | null {
      const last = previous;
      previous = atMs;
      if (last === null) return null;
      const late = atMs - last - periodMs;
      return late >= LONG_TASK_MS
        ? { startTime: last + periodMs, duration: late }
        : null;
    },
  };
}

export function inputDelay(
  eventAtMs: number,
  paintedAtMs: number
): number | null {
  if (!Number.isFinite(eventAtMs) || !Number.isFinite(paintedAtMs)) return null;
  if (eventAtMs > paintedAtMs) return null;
  return paintedAtMs - eventAtMs;
}

export function createIdleWatch(options?: {
  readonly memoryAfterMs?: number;
  readonly minuteMs?: number;
}) {
  const memoryAfterMs = options?.memoryAfterMs ?? 300_000;
  const minuteMs = options?.minuteMs ?? 60_000;
  assert.positive(minuteMs, 'idle watch minute interval must be positive');
  let spellStart: number | null = null;
  let minuteStart: number | null = null;
  let memoryTaken = false;
  return {
    active(atMs: number): void {
      spellStart = atMs;
      minuteStart = atMs;
      memoryTaken = false;
    },
    hidden(atMs: number): void {
      spellStart ??= atMs;
      minuteStart = null;
    },
    due(atMs: number): {
      readonly minutes: readonly (readonly [number, number])[];
      readonly memory: boolean;
    } {
      assert.positive(minuteMs, 'idle watch minute interval must be positive');
      const minutes: (readonly [number, number])[] = [];
      const completed =
        minuteStart === null
          ? 0
          : Math.max(0, Math.floor((atMs - minuteStart) / minuteMs));
      for (let index = 0; index < completed && minuteStart !== null; index++) {
        minutes.push([minuteStart, minuteStart + minuteMs]);
        minuteStart += minuteMs;
      }
      const memory =
        spellStart !== null &&
        !memoryTaken &&
        atMs - spellStart >= memoryAfterMs;
      if (memory) memoryTaken = true;
      return { minutes, memory };
    },
  };
}

export function createOnScreenMinutes(minuteMs = 60_000) {
  let start: number | null = null;
  let worst = 0;
  const take = (atMs: number): number => {
    const longest = Math.floor(worst);
    worst = 0;
    start = atMs;
    return longest;
  };
  return {
    shown(atMs: number): void {
      if (start !== null) return;
      start = atMs;
      worst = 0;
    },
    frame(durationMs: number): void {
      if (start === null || !Number.isFinite(durationMs)) return;
      worst = Math.max(worst, durationMs);
    },
    due(atMs: number): number | null {
      if (start === null || atMs - start < minuteMs) return null;
      return take(atMs);
    },
    hidden(atMs: number): number | null {
      if (start === null) return null;
      const spent = atMs > start || worst > 0;
      const longest = take(atMs);
      start = null;
      return spent ? longest : null;
    },
  };
}
