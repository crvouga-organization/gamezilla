import type { Timers } from '@platform/clock-shared/types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';

export const RECONCILE_MAX_TICKS_PUSHED = 120;
export const RECONCILE_MAX_TICKS_UNPUSHED = 8;

type QuietScope = {
  hash: string | null;
  every: number;
  waited: number;
  probing: boolean;
  wasPushed: boolean;
};

type Answer =
  | Exclude<QueryResponse, { status: 'ok' }>
  | { readonly status: 'ok'; readonly hash: string };

type Backoff = {
  readonly due: (scope: string, pushed: boolean) => boolean;
  readonly answered: (scope: string, response: Answer) => void;
  readonly forget: (scope: string) => void;
  readonly reset: () => void;
};

export type PushCovers = (scope: string) => boolean;

export type ReconcileTick = Omit<Backoff, 'due'> & {
  readonly start: () => void;
  readonly stop: () => void;
  readonly setPushCovers: (covers: PushCovers | null) => void;
};

type ReconcileTickOptions = {
  readonly timers: Timers;
  readonly intervalMs: number;
  readonly canAsk: () => boolean;
  readonly scopes: () => readonly string[];
  readonly ask: (scopes: 'all' | readonly string[]) => void;
};

function isUnchanged(state: QuietScope, response: Answer): boolean {
  if (response.status === 'not_modified') return true;
  if (response.status !== 'ok') return false;
  const same = response.hash === state.hash;
  state.hash = response.hash;
  return same;
}

function restart(state: QuietScope): void {
  state.every = 1;
  state.waited = 0;
}

function createBackoff(): Backoff {
  const scopes = new Map<string, QuietScope>();
  const stateOf = (scope: string): QuietScope => {
    let state = scopes.get(scope);
    if (state === undefined) {
      state = {
        hash: null,
        every: 1,
        waited: 0,
        probing: false,
        wasPushed: false,
      };
      scopes.set(scope, state);
    }
    return state;
  };
  return {
    due: (scope, pushed) => {
      const state = stateOf(scope);
      if (state.wasPushed && !pushed) {
        restart(state);
        state.wasPushed = false;
        state.probing = true;
        return true;
      }
      state.wasPushed = pushed;
      state.waited += 1;
      if (state.waited < state.every) return false;
      state.waited = 0;
      state.probing = true;
      return true;
    },
    answered: (scope, response) => {
      const state = stateOf(scope);
      if (!isUnchanged(state, response)) restart(state);
      else if (state.probing) {
        const cap = state.wasPushed
          ? RECONCILE_MAX_TICKS_PUSHED
          : RECONCILE_MAX_TICKS_UNPUSHED;
        state.every = Math.min(state.every * 2, cap);
      }
      state.probing = false;
    },
    forget: (scope) => {
      scopes.delete(scope);
    },
    reset: () => {
      for (const state of scopes.values()) restart(state);
    },
  };
}

export const FOREGROUND_RECONCILE_FRESH_MS = 900_000;

export function isForegroundSyncFresh(args: {
  readonly pushCovers: PushCovers | null;
  readonly lastSyncedAtMs: number | null;
  readonly now: (() => number) | undefined;
  readonly activeScopes: readonly string[];
}): boolean {
  if (
    args.pushCovers === null ||
    args.lastSyncedAtMs === null ||
    args.now === undefined
  ) {
    return false;
  }
  const elapsed = args.now() - args.lastSyncedAtMs;
  if (elapsed < 0 || elapsed >= FOREGROUND_RECONCILE_FRESH_MS) return false;
  if (args.activeScopes.length === 0) return true;
  return args.activeScopes.every((scope) => args.pushCovers?.(scope) === true);
}

export function createReconcileTick(
  options: ReconcileTickOptions
): ReconcileTick {
  const backoff = createBackoff();
  let pushCovers: PushCovers | null = null;
  let timer: unknown = null;
  const tick = (): void => {
    if (!options.canAsk()) return;
    const active = options.scopes();
    const due = active.filter((scope) =>
      backoff.due(scope, pushCovers?.(scope) === true)
    );
    if (due.length === active.length) options.ask('all');
    else if (due.length > 0) options.ask(due);
  };
  return {
    answered: backoff.answered,
    forget: backoff.forget,
    reset: backoff.reset,
    setPushCovers: (covers) => {
      pushCovers = covers;
    },
    start: () => {
      if (timer !== null || options.intervalMs <= 0) return;
      timer = options.timers.setInterval(tick, options.intervalMs);
    },
    stop: () => {
      if (timer === null) return;
      options.timers.clearInterval(timer);
      timer = null;
    },
  };
}
