import type { Timers } from '@platform/clock-shared/types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';

export const RECONCILE_FIRST_TICKS_PUSHED = 20;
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
  readonly saved: () => void;
  readonly reset: () => void;
};

export type PushCovers = (scope: string) => boolean;

export type ReconcileTick = Omit<Backoff, 'due'> & {
  readonly start: () => void;
  readonly stop: () => void;
};

type NamedScope = { readonly scope: string; readonly name: string };

type ReconcileTickOptions = {
  readonly timers: Timers;
  readonly intervalMs: number;
  readonly canAsk: () => boolean;
  readonly lists: () => readonly NamedScope[];
  readonly checks: {
    readonly covers: PushCovers;
    readonly keepsCurrent: (list: NamedScope) => boolean;
    readonly dueAtTick: () => readonly string[];
    readonly expectsLink?: () => boolean;
  };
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
  state.every = state.wasPushed ? RECONCILE_FIRST_TICKS_PUSHED : 1;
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
      if (state.wasPushed !== pushed) {
        state.wasPushed = pushed;
        restart(state);
        if (!pushed) {
          state.probing = true;
          return true;
        }
      }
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
    saved: () => {
      for (const state of scopes.values()) {
        if (!state.wasPushed) restart(state);
      }
    },
    reset: () => {
      for (const state of scopes.values()) restart(state);
    },
  };
}

export const FOREGROUND_RECONCILE_FRESH_MS = 900_000;
export const RECONCILE_CLOSED_WS_MAX_MS = 3_600_000;

export function isForegroundSyncFresh(args: {
  readonly pushCovers: PushCovers;
  readonly lastSyncedAtMs: number | null;
  readonly now: (() => number) | undefined;
  readonly activeScopes: readonly string[];
}): boolean {
  if (args.lastSyncedAtMs === null || args.now === undefined) {
    return false;
  }
  const elapsed = args.now() - args.lastSyncedAtMs;
  if (elapsed < 0 || elapsed >= FOREGROUND_RECONCILE_FRESH_MS) return false;
  return args.activeScopes.every(args.pushCovers);
}

function createClosedWsTicker(
  intervalMs: number,
  ask: ReconcileTickOptions['ask']
) {
  const firstTicks =
    intervalMs > 0
      ? Math.max(1, Math.ceil(FOREGROUND_RECONCILE_FRESH_MS / intervalMs))
      : 1;
  const maxTicks =
    intervalMs > 0
      ? Math.max(firstTicks, Math.ceil(RECONCILE_CLOSED_WS_MAX_MS / intervalMs))
      : 1;
  let every = firstTicks;
  let waited = 0;
  return {
    reset: () => {
      every = firstTicks;
      waited = 0;
    },
    tick: (late: ReadonlySet<string>): void => {
      waited += 1;
      if (waited >= every) {
        waited = 0;
        every = Math.min(every * 2, maxTicks);
        ask('all');
        return;
      }
      if (late.size > 0) ask([...late]);
    },
  };
}

export function createReconcileTick(
  options: ReconcileTickOptions
): ReconcileTick {
  const { checks } = options;
  const backoff = createBackoff();
  const closed = createClosedWsTicker(options.intervalMs, options.ask);
  let timer: unknown = null;
  const tick = (): void => {
    if (!options.canAsk()) return;
    const active = options.lists();
    const late = new Set(checks.dueAtTick());
    if (checks.expectsLink?.() === false) {
      if (active.length > 0) closed.tick(late);
      return;
    }
    const due = active.filter((list) =>
      checks.keepsCurrent(list)
        ? late.has(list.scope)
        : backoff.due(list.scope, checks.covers(list.scope)) ||
          late.has(list.scope)
    );
    if (due.length === active.length) options.ask('all');
    else if (due.length > 0) options.ask(due.map(({ scope }) => scope));
  };
  return {
    answered: (scope, response) => {
      if (response.status === 'ok') closed.reset();
      backoff.answered(scope, response);
    },
    forget: backoff.forget,
    saved: () => {
      closed.reset();
      backoff.saved();
    },
    reset: () => {
      closed.reset();
      backoff.reset();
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
