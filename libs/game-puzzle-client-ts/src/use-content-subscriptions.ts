import { useSyncEngineInstance } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type {
  SubscribeQueriesHandle,
  SyncEngine,
  SyncEngineQuerySubscriptionSpec,
} from '@pkgs/sync-engine-client-ts/sync-engine-port';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';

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
  latestSpecs: readonly SyncEngineQuerySubscriptionSpec[];
  gen: number;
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

function hasRemainingWanted(
  specs: readonly SyncEngineQuerySubscriptionSpec[],
  active: ReadonlyMap<string, SubscribeQueriesHandle>
): boolean {
  return specs.some((spec) => !active.has(specKey(spec)));
}

function reconcileSubscriptions(args: {
  readonly engine: SyncEngine;
  readonly state: PacingState;
  readonly specs: readonly SyncEngineQuerySubscriptionSpec[];
  readonly options: ContentSubscriptionsOptions | undefined;
  readonly onSettled: () => void;
}): { readonly added: boolean; readonly complete: boolean } {
  const { engine, state, specs, options, onSettled } = args;
  const wanted = wantedMap(specs);
  pruneInactive(state, wanted);
  const maxPending = options?.maxPending;
  let inFlight =
    maxPending === undefined ? 0 : countInFlightPaced(state, wanted, options);
  let added = false;

  for (const [key, spec] of wanted) {
    if (state.active.has(key)) continue;
    const immediate = isImmediateSpec(spec, options);
    if (!immediate && maxPending !== undefined && inFlight >= maxPending) {
      continue;
    }
    const handle = engine.subscribeQueries([spec]);
    state.active.set(key, handle);
    added = true;
    if (!immediate) inFlight += 1;
    void handle.ready.then((ok) => {
      if (!state.live || state.active.get(key) !== handle) return;
      if (ok) state.settled.add(key);
      if (ok && hasRemainingWanted(state.latestSpecs, state.active)) {
        onSettled();
      }
    });
  }

  return { added, complete: state.active.size === wanted.size };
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
    latestSpecs: [],
    gen: 0,
    live: true,
    refillQueued: false,
  };
}

function settleReadiness(
  state: PacingState,
  generation: number,
  setReady: (value: boolean) => void
): void {
  void Promise.all([...state.active.values()].map((sub) => sub.ready)).then(
    (values) => {
      if (state.live && state.gen === generation) {
        setReady(values.every(Boolean));
      }
    }
  );
}

export function useContentSubscriptions(
  readRequests: Accessor<readonly SyncEngineQuerySubscriptionSpec[]>,
  options?: ContentSubscriptionsOptions
): Accessor<boolean> {
  const engine = useSyncEngineInstance();
  const requests = createMemo(readRequests, {
    equals: (left, right) => JSON.stringify(left) === JSON.stringify(right),
  });
  const state = createPacingState();
  const [ready, setReady] = createSignal(false);
  const [refillTick, setRefillTick] = createSignal(0);
  const onSettled = scheduleRefill(state, () => setRefillTick((n) => n + 1));

  onCleanup(() => {
    state.live = false;
    for (const handle of state.active.values()) handle.unsubscribe();
    state.active.clear();
    state.settled.clear();
  });

  createEffect(
    () => ({ specs: requests(), tick: refillTick() }),
    ({ specs }) => {
      state.latestSpecs = specs;
      const { added, complete } = reconcileSubscriptions({
        engine,
        state,
        specs,
        options,
        onSettled,
      });
      const generation = (state.gen += 1);
      if (specs.length === 0) {
        setReady(true);
        return;
      }
      if (added || !complete) setReady(false);
      if (complete) settleReadiness(state, generation, setReady);
    }
  );

  return ready;
}

export function useContentPlanSubscriptions(
  primary: Accessor<readonly SyncEngineQuerySubscriptionSpec[]>,
  preload: Accessor<readonly SyncEngineQuerySubscriptionSpec[]>
): Accessor<boolean> {
  const ready = useContentSubscriptions(primary);
  useContentSubscriptions(preload, CONTENT_PRELOAD_OPTIONS);
  return ready;
}
