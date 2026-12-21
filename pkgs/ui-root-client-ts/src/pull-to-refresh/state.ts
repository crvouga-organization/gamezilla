export type ScreenRefreshHandler = () => Promise<void> | void;

export type PullPoint = {
  readonly x: number;
  readonly y: number;
};

export type PullToRefreshConfig = {
  readonly slopPx?: number | undefined;
  readonly thresholdPx?: number | undefined;
  readonly restingPx?: number | undefined;
  readonly maxPullPx?: number | undefined;
  readonly damping?: number | undefined;
};

export type PullToRefreshPhase =
  | 'idle'
  | 'pending'
  | 'rejected'
  | 'pulling'
  | 'refreshing'
  | 'settling';

export type PullToRefreshContentAttrs = {
  readonly 'data-pulling'?: '' | undefined;
  readonly 'data-pull-settling'?: '' | undefined;
  readonly 'data-pull-refreshing'?: '' | undefined;
};

export type PullToRefreshHostAttrs = {
  readonly 'data-pull-refresh-phase'?: PullToRefreshPhase | undefined;
};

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

export const PULL_DEFAULTS = {
  slopPx: 8,
  thresholdPx: 52,
  restingPx: 48,
  maxPullPx: 108,
  damping: 0.85,
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveThreshold(config?: PullToRefreshConfig): number {
  return config?.thresholdPx ?? PULL_DEFAULTS.thresholdPx;
}

export function dampedPullDistance(
  rawDelta: number,
  config?: PullToRefreshConfig
): number {
  if (rawDelta <= 0) return 0;
  const maxPull = config?.maxPullPx ?? PULL_DEFAULTS.maxPullPx;
  const damping = config?.damping ?? PULL_DEFAULTS.damping;
  const scaled = rawDelta * damping;
  const denominator = maxPull + scaled;
  if (denominator <= 0) return 0;
  const distance = (scaled * maxPull) / denominator;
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

export function isDownwardPullDelta(
  dx: number,
  dy: number,
  slopPx: number = PULL_DEFAULTS.slopPx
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

function pullingState(
  anchorY: number,
  pointY: number,
  config?: PullToRefreshConfig
): Extract<PullToRefreshState, { readonly phase: 'pulling' }> {
  const rawDelta = Math.max(0, pointY - anchorY);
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

export function movePull(
  state: PullToRefreshState,
  point: PullPoint,
  config?: PullToRefreshConfig,
  canEngage?: () => boolean
): PullToRefreshState {
  if (state.phase === 'pending') {
    const slop = config?.slopPx ?? PULL_DEFAULTS.slopPx;
    const verdict = isDownwardPullDelta(
      point.x - state.start.x,
      point.y - state.start.y,
      slop
    );
    if (verdict === 'pending') return state;
    if (verdict === 'reject') return { phase: 'rejected' };
    if (canEngage !== undefined && !canEngage()) return { phase: 'rejected' };
    return pullingState(state.start.y + slop, point.y, config);
  }
  if (state.phase !== 'pulling') return state;
  return pullingState(state.anchorY, point.y, config);
}

export function commitPull(
  state: PullToRefreshState,
  config?: PullToRefreshConfig
): { readonly next: PullToRefreshState; readonly trigger: boolean } {
  if (state.phase !== 'pulling') {
    return { next: { phase: 'idle' }, trigger: false };
  }
  if (state.armed) {
    return {
      next: {
        phase: 'refreshing',
        distance: config?.restingPx ?? PULL_DEFAULTS.restingPx,
      },
      trigger: true,
    };
  }
  return {
    next: state.distance > 0 ? { phase: 'settling' } : { phase: 'idle' },
    trigger: false,
  };
}

export function cancelPull(state: PullToRefreshState): PullToRefreshState {
  if (state.phase === 'pulling' && state.distance > 0) {
    return { phase: 'settling' };
  }
  return { phase: 'idle' };
}

export function advancePullSettle(
  state: PullToRefreshState
): PullToRefreshState {
  if (state.phase === 'refreshing') return { phase: 'settling' };
  if (state.phase === 'settling') return { phase: 'idle' };
  return state;
}
