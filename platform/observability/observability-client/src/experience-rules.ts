import type {
  ExperienceOsFamily,
  ExperienceStage,
} from '@platform/observability-shared/experience-metrics';

export type RequestResult =
  | { readonly kind: 'response'; readonly status: number }
  | {
      readonly kind: 'failed';
      readonly aborted: boolean;
      readonly online: boolean;
    };

export function requestOutcome(result: RequestResult): boolean | null {
  if (result.kind === 'response') return result.status < 500;
  if (result.aborted || !result.online) return null;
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

export function inputDelay(
  eventAtMs: number,
  paintedAtMs: number
): number | null {
  if (!Number.isFinite(eventAtMs) || !Number.isFinite(paintedAtMs)) return null;
  if (eventAtMs > paintedAtMs) return null;
  return paintedAtMs - eventAtMs;
}
