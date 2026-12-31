import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type {
  SubscribeQueriesHandle,
  SyncEngine,
  SyncEngineQuerySubscriptionSpec,
} from '@platform/sync-engine-client/sync-engine-port';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';

type ContentSubscriptionsOptions = {
  readonly maxPending?: number;
  readonly immediateNames?: ReadonlySet<string>;
};

export const CONTENT_PRELOAD_OPTIONS: ContentSubscriptionsOptions = {
  maxPending: 6,
  immediateNames: new Set(['puzzleContentPackProgress']),
};

type PacingState = {
  readonly active: Map<string, SubscribeQueriesHandle>;
  readonly settled: Set<string>;
  wantedCount: number;
  live: boolean;
  refillQueued: boolean;
};

function specKey(spec: SyncEngineQuerySubscriptionSpec): string {
  const keys = Object.keys(spec.params).sort();
  const sorted = keys.map((key) => [key, spec.params[key]] as const);
  return `${spec.name}\0${JSON.stringify(sorted)}`;
}

function wantedMap(
  specs: readonly SyncEngineQuerySubscriptionSpec[]
): Map<string, SyncEngineQuerySubscriptionSpec> {
  const wanted = new Map<string, SyncEngineQuerySubscriptionSpec>();
  for (const spec of specs) wanted.set(specKey(spec), spec);
  return wanted;
}

function isImmediateSpec(
  spec: SyncEngineQuerySubscriptionSpec | undefined,
  options: ContentSubscriptionsOptions | undefined
): boolean {
  if (options?.maxPending === undefined) return true;
  if (spec === undefined) return false;
  return options.immediateNames?.has(spec.name) === true;
}

function pruneInactive(
  state: PacingState,
  wanted: ReadonlyMap<string, SyncEngineQuerySubscriptionSpec>
): void {
  for (const [key, handle] of [...state.active]) {
    if (!wanted.has(key)) {
      handle.unsubscribe();
      state.active.delete(key);
      state.settled.delete(key);
    }
  }
}

function countInFlightPaced(
  state: PacingState,
  wanted: ReadonlyMap<string, SyncEngineQuerySubscriptionSpec>,
  options: ContentSubscriptionsOptions | undefined
): number {
  let count = 0;
  for (const key of state.active.keys()) {
    if (!state.settled.has(key) && !isImmediateSpec(wanted.get(key), options)) {
      count += 1;
    }
  }
  return count;
}

function reconcileSubscriptions(args: {
  readonly engine: SyncEngine;
  readonly state: PacingState;
  readonly wanted: ReadonlyMap<string, SyncEngineQuerySubscriptionSpec>;
  readonly options: ContentSubscriptionsOptions | undefined;
  readonly onRefill: () => void;
  readonly onSettled: () => void;
}): void {
  const { engine, state, wanted, options, onRefill, onSettled } = args;
  state.wantedCount = wanted.size;
  pruneInactive(state, wanted);
  const maxPending = options?.maxPending;
  let inFlight =
    maxPending === undefined ? 0 : countInFlightPaced(state, wanted, options);

  for (const [key, spec] of wanted) {
    if (state.active.has(key)) continue;
    const immediate = isImmediateSpec(spec, options);
    if (!immediate && maxPending !== undefined && inFlight >= maxPending) {
      continue;
    }
    const handle = engine.subscribeQueries([spec]);
    state.active.set(key, handle);
    if (!immediate) inFlight += 1;
    void handle.ready.then((ok) => {
      if (!state.live || state.active.get(key) !== handle) return;
      if (ok) {
        state.settled.add(key);
        onSettled();
      }
      if (ok && state.active.size < state.wantedCount) {
        onRefill();
      }
    });
  }
}

function scheduleRefill(state: PacingState, bump: () => void): () => void {
  return () => {
    if (state.refillQueued || !state.live) return;
    state.refillQueued = true;
    void Promise.resolve().then(() => {
      state.refillQueued = false;
      if (state.live) bump();
    });
  };
}

function createPacingState(): PacingState {
  return {
    active: new Map(),
    settled: new Set(),
    wantedCount: 0,
    live: true,
    refillQueued: false,
  };
}

export function useContentSubscriptions(
  readRequests: Accessor<readonly SyncEngineQuerySubscriptionSpec[]>,
  options?: ContentSubscriptionsOptions
): Accessor<boolean> {
  const engine = useSyncEngineInstance();
  const specs = createMemo(readRequests);
  const requests = createMemo(() => wantedMap(specs()));
  const state = createPacingState();
  const [settledTick, setSettledTick] = createSignal(0);
  const [refillTick, setRefillTick] = createSignal(0);
  const onRefill = scheduleRefill(state, () => setRefillTick((n) => n + 1));
  const onSettled = () => setSettledTick((n) => n + 1);

  onCleanup(() => {
    state.live = false;
    for (const handle of state.active.values()) handle.unsubscribe();
    state.active.clear();
    state.settled.clear();
  });

  createSteadyEffect(
    () => ({ wanted: requests(), tick: refillTick() }),
    ({ wanted }) => {
      reconcileSubscriptions({
        engine,
        state,
        wanted,
        options,
        onRefill,
        onSettled,
      });
    }
  );

  return createMemo(() => {
    settledTick();
    for (const key of requests().keys()) {
      if (!state.settled.has(key)) return false;
    }
    return true;
  });
}

export function useContentPlanSubscriptions(
  primary: Accessor<readonly SyncEngineQuerySubscriptionSpec[]>,
  preload: Accessor<readonly SyncEngineQuerySubscriptionSpec[]>
): Accessor<boolean> {
  const ready = useContentSubscriptions(primary);
  useContentSubscriptions(preload, CONTENT_PRELOAD_OPTIONS);
  return ready;
}
