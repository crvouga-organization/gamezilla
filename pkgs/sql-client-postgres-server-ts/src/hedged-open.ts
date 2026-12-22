import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

export type HedgedOpenTimers = Pick<Timers, 'setTimeout' | 'clearTimeout'>;
export type HedgedOpenRole = 'primary' | 'read-lane';

export type OpenHedgedPoolArgs<
  T extends { readonly sqlClient: PostgresSqlClient },
> = {
  readonly open: (role: HedgedOpenRole) => Promise<T>;
  readonly connections: number;
  readonly expectedReads: number;
  readonly hedgeAfterMs: number;
  readonly timers: HedgedOpenTimers;
};

export type HedgedPoolResult<T> = {
  readonly primary: T;
  readonly openingLanes: readonly Promise<PostgresSqlClient>[];
  readonly cleanup: () => Promise<void>;
};

type LaneSlot = {
  readonly promise: Promise<PostgresSqlClient>;
  readonly resolve: (client: PostgresSqlClient) => void;
  readonly reject: (error: unknown) => void;
};

type HedgedState<T extends { readonly sqlClient: PostgresSqlClient }> = {
  readonly args: OpenHedgedPoolArgs<T>;
  readonly laneSlots: readonly LaneSlot[];
  readonly pendingAttempts: Promise<void>[];
  readonly surplusDisconnects: Promise<void>[];
  readonly resolvePool: (result: HedgedPoolResult<T>) => void;
  readonly rejectPool: (error: unknown) => void;
  winner: T | null;
  settled: boolean;
  hedgeStarted: boolean;
  started: number;
  finished: number;
  assignedLanes: number;
  lastError: unknown;
  timer: ReturnType<HedgedOpenTimers['setTimeout']> | undefined;
};

const MAX_HEDGED_CONNECTIONS = 256;

function assertHedgedPoolArgs<
  T extends { readonly sqlClient: PostgresSqlClient },
>(args: OpenHedgedPoolArgs<T>): void {
  assert.positiveInteger(
    args.connections,
    'hedged pool connections must be a positive integer'
  );
  assert.inRange(
    args.connections,
    1,
    MAX_HEDGED_CONNECTIONS,
    'hedged pool connections exceed bound'
  );
  assert.nonNegativeInteger(
    args.expectedReads,
    'hedged pool expectedReads must be a non-negative integer'
  );
  assert.positiveInteger(
    args.hedgeAfterMs,
    'hedged pool hedgeAfterMs must be a positive integer'
  );
}

function createLaneSlots(count: number): LaneSlot[] {
  assert.nonNegativeInteger(count, 'lane slot count must be non-negative');
  assert.inRange(count, 0, MAX_HEDGED_CONNECTIONS, 'lane slot count bounded');
  return Array.from({ length: count }, () => {
    const deferred = Promise.withResolvers<PostgresSqlClient>();
    deferred.promise.catch(() => undefined);
    return deferred;
  });
}

function rejectRemainingSlots(
  slots: readonly LaneSlot[],
  fromIndex: number,
  error: unknown
): void {
  for (let i = fromIndex; i < slots.length; i += 1) {
    slots[i]?.reject(error);
  }
}

function disconnectQuietly(client: PostgresSqlClient): Promise<void> {
  return client.disconnect().catch(() => undefined);
}

function clearHedgeTimer<T extends { readonly sqlClient: PostgresSqlClient }>(
  state: HedgedState<T>
): void {
  if (state.timer === undefined) return;
  state.args.timers.clearTimeout(state.timer);
  state.timer = undefined;
}

function settleUnfilledLanesIfDone<
  T extends { readonly sqlClient: PostgresSqlClient },
>(state: HedgedState<T>): void {
  if (state.finished < state.started) return;
  rejectRemainingSlots(
    state.laneSlots,
    state.assignedLanes,
    state.lastError ?? new Error('no additional read lane opened')
  );
  state.assignedLanes = state.laneSlots.length;
}

function cleanupPool<T extends { readonly sqlClient: PostgresSqlClient }>(
  state: HedgedState<T>
): Promise<void> {
  return Promise.allSettled(state.pendingAttempts).then(async () => {
    await Promise.allSettled(state.surplusDisconnects);
  });
}

function failIfAllExhausted<
  T extends { readonly sqlClient: PostgresSqlClient },
>(state: HedgedState<T>, error: unknown): void {
  if (state.winner !== null) {
    settleUnfilledLanesIfDone(state);
    return;
  }
  if (state.finished < state.started || state.settled) return;
  state.settled = true;
  clearHedgeTimer(state);
  rejectRemainingSlots(state.laneSlots, state.assignedLanes, error);
  state.assignedLanes = state.laneSlots.length;
  state.rejectPool(error);
}

function onAttemptResolved<T extends { readonly sqlClient: PostgresSqlClient }>(
  state: HedgedState<T>,
  opened: T
): void {
  state.finished += 1;
  if (state.winner === null && !state.settled) {
    state.winner = opened;
    state.settled = true;
    clearHedgeTimer(state);
    settleUnfilledLanesIfDone(state);
    state.resolvePool({
      primary: opened,
      openingLanes: state.laneSlots.map((slot) => slot.promise),
      cleanup: () => cleanupPool(state),
    });
    return;
  }
  if (state.winner !== null && state.assignedLanes < state.laneSlots.length) {
    const slot = state.laneSlots[state.assignedLanes];
    state.assignedLanes += 1;
    slot?.resolve(opened.sqlClient);
    settleUnfilledLanesIfDone(state);
    return;
  }
  state.surplusDisconnects.push(disconnectQuietly(opened.sqlClient));
  settleUnfilledLanesIfDone(state);
}

function onFinalRejected<T extends { readonly sqlClient: PostgresSqlClient }>(
  state: HedgedState<T>,
  error: unknown
): void {
  state.finished += 1;
  state.lastError = error;
  failIfAllExhausted(state, error);
}

function launchHedge<T extends { readonly sqlClient: PostgresSqlClient }>(
  state: HedgedState<T>
): void {
  if (state.settled || state.hedgeStarted) return;
  state.hedgeStarted = true;
  clearHedgeTimer(state);
  state.started += 1;
  const attempt = state.args.open('primary').then(
    (opened) => onAttemptResolved(state, opened),
    (error: unknown) => onFinalRejected(state, error)
  );
  state.pendingAttempts.push(attempt);
}

function onInitialRejected<T extends { readonly sqlClient: PostgresSqlClient }>(
  state: HedgedState<T>,
  error: unknown
): void {
  state.finished += 1;
  state.lastError = error;
  if (state.winner !== null) {
    settleUnfilledLanesIfDone(state);
    return;
  }
  if (state.finished < state.started) return;
  if (!state.hedgeStarted) {
    launchHedge(state);
    return;
  }
  failIfAllExhausted(state, error);
}

function launchInitialAttempt<
  T extends { readonly sqlClient: PostgresSqlClient },
>(state: HedgedState<T>, role: HedgedOpenRole): void {
  state.started += 1;
  const attempt = state.args.open(role).then(
    (opened) => onAttemptResolved(state, opened),
    (error: unknown) => onInitialRejected(state, error)
  );
  state.pendingAttempts.push(attempt);
}

export function openHedgedPool<
  T extends { readonly sqlClient: PostgresSqlClient },
>(args: OpenHedgedPoolArgs<T>): Promise<HedgedPoolResult<T>> {
  assertHedgedPoolArgs(args);
  const extraSlots = Math.min(args.expectedReads, args.connections - 1);
  return new Promise<HedgedPoolResult<T>>((resolvePool, rejectPool) => {
    const state: HedgedState<T> = {
      args,
      laneSlots: createLaneSlots(extraSlots),
      pendingAttempts: [],
      surplusDisconnects: [],
      resolvePool,
      rejectPool,
      winner: null,
      settled: false,
      hedgeStarted: false,
      started: 0,
      finished: 0,
      assignedLanes: 0,
      lastError: undefined,
      timer: undefined,
    };
    launchInitialAttempt(state, 'primary');
    for (let i = 0; i < extraSlots; i += 1) {
      launchInitialAttempt(state, 'read-lane');
    }
    if (!state.settled) {
      state.timer = args.timers.setTimeout(() => {
        state.timer = undefined;
        launchHedge(state);
      }, args.hedgeAfterMs);
    }
  });
}
