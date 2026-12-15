export type PullPoint = {
  readonly x: number;
  readonly y: number;
};

export type PullToRefreshConfig = {
  /** Minimum movement in px before deciding pull vs scroll/horizontal swipe. */
  readonly slopPx?: number | undefined;
  /** Damped pull distance in px required to arm a refresh on release. */
  readonly thresholdPx?: number | undefined;
  /** Offset in px where the content rests while refreshing. */
  readonly restingPx?: number | undefined;
  /** Asymptotic ceiling for rubber-band pull distance in px. */
  readonly maxPullPx?: number | undefined;
  /** Initial rubber-band resistance multiplier (`0 < damping <= 1`). */
  readonly damping?: number | undefined;
};

export type PullToRefreshPhase =
  | 'idle'
  | 'pending'
  | 'rejected'
  | 'pulling'
  | 'refreshing'
  | 'settling';

export type PullToRefreshState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'pending'; readonly start: PullPoint }
  | { readonly phase: 'rejected' }
  | {
      readonly phase: 'pulling';
      readonly anchorY: number;
      readonly rawDelta: number;
      readonly distance: number;
      readonly progress: number;
      readonly armed: boolean;
    }
  | {
      readonly phase: 'refreshing';
      readonly distance: number;
    }
  | {
      readonly phase: 'settling';
    };

export const DEFAULT_PULL_SLOP_PX = 8;
export const DEFAULT_PULL_THRESHOLD_PX = 52;
export const DEFAULT_PULL_RESTING_PX = 48;
export const DEFAULT_PULL_MAX_PX = 108;
export const DEFAULT_PULL_DAMPING = 0.85;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveThreshold(config?: PullToRefreshConfig): number {
  return config?.thresholdPx ?? DEFAULT_PULL_THRESHOLD_PX;
}

export function resolvePullRestingPx(config?: PullToRefreshConfig): number {
  return config?.restingPx ?? DEFAULT_PULL_RESTING_PX;
}

/** Rubber-band curve that yields easily at first and resists smoothly near the cap. */
export function dampedPullDistance(
  rawDelta: number,
  config?: PullToRefreshConfig
): number {
  if (rawDelta <= 0) return 0;
  const maxPull = config?.maxPullPx ?? DEFAULT_PULL_MAX_PX;
  const damping = config?.damping ?? DEFAULT_PULL_DAMPING;
  const scaled = rawDelta * damping;
  const distance = (scaled * maxPull) / (maxPull + scaled);
  return Math.round(distance * 100) / 100;
}

export function pullProgress(
  distance: number,
  config?: PullToRefreshConfig
): number {
  const threshold = resolveThreshold(config);
  if (threshold <= 0) return distance > 0 ? 1 : 0;
  return clamp(distance / threshold, 0, 1);
}

export function pullTransformCss(distance: number): string | undefined {
  if (distance <= 0) return undefined;
  const rounded = Math.round(distance * 100) / 100;
  if (rounded <= 0) return undefined;
  return `translate3d(0px, ${rounded}px, 0)`;
}

/** True when a delta from pointerdown has crossed slop clearly downward. */
export function isDownwardPullDelta(
  dx: number,
  dy: number,
  slopPx = DEFAULT_PULL_SLOP_PX
): 'pull' | 'reject' | 'pending' {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < slopPx && absY < slopPx) return 'pending';
  if (dy > 0 && dy > absX) return 'pull';
  return 'reject';
}

export function startPull(point: PullPoint): PullToRefreshState {
  return { phase: 'pending', start: point };
}

export function movePull(
  state: PullToRefreshState,
  point: PullPoint,
  config?: PullToRefreshConfig,
  canEngage?: () => boolean
): PullToRefreshState {
  if (state.phase === 'pending') {
    const slop = config?.slopPx ?? DEFAULT_PULL_SLOP_PX;
    const verdict = isDownwardPullDelta(
      point.x - state.start.x,
      point.y - state.start.y,
      slop
    );
    if (verdict === 'pending') return state;
    if (verdict === 'reject') return { phase: 'rejected' };
    if (canEngage !== undefined && !canEngage()) return { phase: 'rejected' };
    const anchorY = state.start.y + slop;
    const rawDelta = Math.max(0, point.y - anchorY);
    const distance = dampedPullDistance(rawDelta, config);
    const threshold = resolveThreshold(config);
    return {
      phase: 'pulling',
      anchorY,
      rawDelta,
      distance,
      progress: pullProgress(distance, config),
      armed: distance >= threshold,
    };
  }
  if (state.phase !== 'pulling') return state;
  const rawDelta = Math.max(0, point.y - state.anchorY);
  const distance = dampedPullDistance(rawDelta, config);
  const threshold = resolveThreshold(config);
  return {
    phase: 'pulling',
    anchorY: state.anchorY,
    rawDelta,
    distance,
    progress: pullProgress(distance, config),
    armed: distance >= threshold,
  };
}

export function releasePull(
  state: PullToRefreshState,
  commit: boolean,
  config?: PullToRefreshConfig
): { readonly next: PullToRefreshState; readonly trigger: boolean } {
  if (state.phase !== 'pulling') {
    return { next: { phase: 'idle' }, trigger: false };
  }
  if (commit && state.armed) {
    return {
      next: { phase: 'refreshing', distance: resolvePullRestingPx(config) },
      trigger: true,
    };
  }
  return {
    next: state.distance > 0 ? { phase: 'settling' } : { phase: 'idle' },
    trigger: false,
  };
}

export function completePullRefresh(
  state: PullToRefreshState
): PullToRefreshState {
  if (state.phase !== 'refreshing') return state;
  return { phase: 'settling' };
}

export function finishPullSettle(
  state: PullToRefreshState
): PullToRefreshState {
  if (state.phase !== 'settling') return state;
  return { phase: 'idle' };
}

export function pullOffsetPx(state: PullToRefreshState): number {
  if (state.phase === 'pulling' || state.phase === 'refreshing') {
    return state.distance;
  }
  return 0;
}
