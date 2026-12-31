import { assert } from '@platform/assert-shared/singleton';
import { createIdPages } from '@platform/sync-engine-client/create-query';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { PROFILES_BY_IDS_QUERY_NAME } from '@product/profile-shared/profiles-by-ids-name';
import {
  type Accessor,
  createEffect,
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

function createProfilePool(
  engine: ProfileSubscriber,
  dispose: () => void
): ProfilePool {
  const callers = new Set<Caller>();
  const active = new Map<Page, () => void>();
  const settled = new Set<string>();
  const unsure = new Set<string>();
  const [revision, update] = createSignal(0);
  const pages = createIdPages(() => {
    revision();
    const ids: string[] = [];
    for (const caller of callers) {
      for (const id of caller.ids) ids.push(id);
    }
    return ids;
  }, MAX_SYNCED_PROFILES);

  function notify() {
    for (const { ids, settle } of callers) {
      if (ids.length && ids.every((id) => settled.has(id))) settle(ids);
    }
  }

  function isUnsure(ids: Page): boolean {
    return ids.some((id) => unsure.has(id));
  }

  function askAgain(ids: Page) {
    engine
      .subscribeQuery(PROFILES_BY_IDS_QUERY_NAME, { ids }, { asksAgain: true })
      .unsubscribe();
  }

  function subscribe(ids: Page) {
    const handle = engine.subscribeQuery(
      PROFILES_BY_IDS_QUERY_NAME,
      { ids },
      { asksAgain: isUnsure(ids) }
    );
    active.set(ids, handle.unsubscribe);
    void handle.waitForFirstSync().then(() => {
      if (!active.has(ids)) return;
      for (const id of ids) settled.add(id);
      notify();
    });
  }

  createEffect(
    () => ({ pages: pages(), revision: revision() }),
    ({ pages }) => {
      assert.nonNegativeInteger(
        pages.length,
        'synced profile chunk count must be a nonnegative integer'
      );
      const next = new Set(pages);
      for (const [ids, unsubscribe] of active) {
        if (next.has(ids)) continue;
        unsubscribe();
        active.delete(ids);
        for (const id of ids) settled.delete(id);
      }
      for (const ids of pages) {
        if (!active.has(ids)) subscribe(ids);
        else if (isUnsure(ids)) askAgain(ids);
      }
      unsure.clear();
      notify();
    }
  );
  onCleanup(() => {
    for (const unsubscribe of active.values()) unsubscribe();
    active.clear();
  });
  return {
    callers,
    refresh: () => update((n) => n + 1),
    askAgain: (ids) => {
      for (const id of ids) unsure.add(id);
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
  createEffect(wanted, (list) => {
    caller.ids = list;
    if (options.asksAgain === true) pool.askAgain(list);
    else pool.refresh();
  });
  return () => {
    const list = wanted();
    return list.length > 0 && settledIds() === list;
  };
}
