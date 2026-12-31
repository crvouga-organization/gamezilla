import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createIdPages } from '@platform/sync-engine-client/create-query';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { PROFILES_BY_IDS_QUERY_NAME } from '@product/profile-shared/profiles-by-ids-name';
import {
  type Accessor,
  createMemo,
  createRoot,
  createSignal,
  onCleanup,
  runWithOwner,
} from 'solid-js';

const MAX_SYNCED_PROFILES = 200;
type ProfileSubscriber = Pick<SyncEngine, 'subscribeQuery'>;
type Page = readonly string[];
type Caller = {
  ids: readonly string[];
  readonly settle: (ids: readonly string[]) => void;
};

type ProfilePool = {
  readonly callers: Set<Caller>;
  readonly refresh: () => void;
  readonly askAgain: (ids: readonly string[]) => void;
  readonly dispose: () => void;
};

const ENGINE_POOLS = new WeakMap<ProfileSubscriber, ProfilePool>();

function poolFor(engine: ProfileSubscriber): ProfilePool {
  const existing = ENGINE_POOLS.get(engine);
  if (existing !== undefined) return existing;
  const created = runWithOwner(null, () =>
    createRoot((dispose) => createProfilePool(engine, dispose))
  );
  ENGINE_POOLS.set(engine, created);
  return created;
}

type PoolState = {
  readonly engine: ProfileSubscriber;
  readonly callers: Set<Caller>;
  readonly active: Map<Page, () => void>;
  readonly settled: Set<string>;
  readonly unsure: Set<string>;
};

function notify({ callers, settled }: PoolState) {
  for (const { ids, settle } of callers) {
    if (ids.length && ids.every((id) => settled.has(id))) settle(ids);
  }
}

function isUnsure({ unsure }: PoolState, ids: Page): boolean {
  return ids.some((id) => unsure.has(id));
}

function openPage(state: PoolState, ids: Page) {
  const { engine, active, settled } = state;
  const handle = engine.subscribeQuery(
    PROFILES_BY_IDS_QUERY_NAME,
    { ids },
    { asksAgain: isUnsure(state, ids) }
  );
  active.set(ids, handle.unsubscribe);
  void handle.waitForFirstSync().then(() => {
    if (!active.has(ids)) return;
    for (const id of ids) settled.add(id);
    notify(state);
  });
}

function askPageAgain({ engine }: PoolState, ids: Page) {
  engine
    .subscribeQuery(PROFILES_BY_IDS_QUERY_NAME, { ids }, { asksAgain: true })
    .unsubscribe();
}

function keepPages(state: PoolState, pages: readonly Page[]) {
  const { active, settled, unsure } = state;
  const next = new Set(pages);
  for (const [ids, unsubscribe] of active) {
    if (next.has(ids)) continue;
    unsubscribe();
    active.delete(ids);
    for (const id of ids) settled.delete(id);
  }
  for (const ids of pages) {
    if (!active.has(ids)) openPage(state, ids);
    else if (isUnsure(state, ids)) askPageAgain(state, ids);
  }
  unsure.clear();
  notify(state);
}

function createProfilePool(
  engine: ProfileSubscriber,
  dispose: () => void
): ProfilePool {
  const state: PoolState = {
    engine,
    callers: new Set(),
    active: new Map(),
    settled: new Set(),
    unsure: new Set(),
  };
  const [revision, update] = createSignal(0);
  const pages = createIdPages(() => {
    revision();
    const ids: string[] = [];
    for (const caller of state.callers) {
      for (const id of caller.ids) ids.push(id);
    }
    return ids;
  }, MAX_SYNCED_PROFILES);
  createSteadyEffect(
    () => ({ pages: pages(), revision: revision() }),
    ({ pages }) => {
      assert.nonNegativeInteger(
        pages.length,
        'synced profile chunk count must be a nonnegative integer'
      );
      keepPages(state, pages);
    }
  );
  onCleanup(() => {
    for (const unsubscribe of state.active.values()) unsubscribe();
    state.active.clear();
  });
  return {
    callers: state.callers,
    refresh: () => update((n) => n + 1),
    askAgain: (ids) => {
      for (const id of ids) state.unsure.add(id);
      update((n) => n + 1);
    },
    dispose,
  };
}

export function useSyncedProfiles(
  ids: Accessor<readonly string[]>,
  options: { readonly asksAgain?: boolean } = {}
): Accessor<boolean> {
  const engine = useSyncEngineInstance();
  const pool = poolFor(engine);
  const [settledIds, setSettledIds] = createSignal<readonly string[]>([]);
  const wanted = createMemo(
    () => [...new Set(ids().filter((id) => id.length > 0))].sort(),
    {
      equals: (a, b) =>
        a.length === b.length && a.every((id, i) => id === b[i]),
    }
  );
  const caller: Caller = { ids: [], settle: setSettledIds };
  pool.callers.add(caller);
  onCleanup(() => {
    pool.callers.delete(caller);
    if (pool.callers.size) pool.refresh();
    else {
      ENGINE_POOLS.delete(engine);
      pool.dispose();
    }
  });
  createSteadyEffect(wanted, (list) => {
    caller.ids = list;
    if (options.asksAgain === true) pool.askAgain(list);
    else pool.refresh();
  });
  return () => {
    const list = wanted();
    return list.length > 0 && settledIds() === list;
  };
}
