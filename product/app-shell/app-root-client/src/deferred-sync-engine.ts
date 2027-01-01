import { present } from '@platform/assert-shared/present';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type {
  SyncEngine,
  WatchSubscription,
} from '@platform/sync-engine-client/sync-engine-port';
import type { QueryWatchOptions } from '@platform/sync-engine-snapshots-client/query-state';
import type { SyncStatusSubscription } from '@platform/sync-engine-snapshots-client/sync-status';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { ReadySyncEngine } from './create-sync-engine-boot-state';
import { BOOT_SYNC_STATUS } from './sync-status-context';

export type DeferredSyncEngine = {
  readonly ready: ReadySyncEngine;
  readonly attach: (real: ReadySyncEngine) => void;
  readonly fail: (error: Error) => void;
};

export function localDbReadiness(
  standIn: DeferredSyncEngine | null,
  opened: () => ReadySyncEngine | null
): () => boolean {
  return () => standIn === null || opened() !== null;
}

type AttachHook = (engine: SyncEngine) => void;
type SnapshotSource<T> = {
  readonly getSnapshot: () => T;
  readonly subscribe: (
    listener: () => void,
    options?: QueryWatchOptions
  ) => () => void;
};

type Bridge = {
  readonly getCurrent: () => SyncEngine | null;
  readonly waitEngine: () => Promise<SyncEngine>;
  readonly onAttach: (hook: AttachHook) => () => void;
  readonly requestWake: () => void;
  readonly requestPush: () => void;
  readonly attach: (real: ReadySyncEngine) => void;
  readonly fail: (error: Error) => void;
  readonly getTurnGames: () => TurnGames | null;
};

function hasChanged(initial: unknown, next: unknown): boolean {
  if (Object.is(initial, next)) return false;
  if (
    Array.isArray(initial) &&
    Array.isArray(next) &&
    initial.length === 0 &&
    next.length === 0
  ) {
    return false;
  }
  return true;
}

function createBridge(): Bridge {
  let current: SyncEngine | null = null;
  let currentTurnGames: TurnGames | null = null;
  let wakeRequested = false;
  let pushRequested = false;
  const hooks = new Set<AttachHook>();
  const resolver = Promise.withResolvers<SyncEngine>();
  void resolver.promise.catch(() => undefined);

  return {
    getCurrent: () => current,
    waitEngine: () =>
      current === null ? resolver.promise : Promise.resolve(current),
    getTurnGames: () => currentTurnGames,
    onAttach: (hook) => {
      if (current !== null) {
        hook(current);
        return () => undefined;
      }
      hooks.add(hook);
      return () => {
        hooks.delete(hook);
      };
    },
    requestWake: () => {
      if (current !== null) current.wakeUploads();
      else wakeRequested = true;
    },
    requestPush: () => {
      if (current !== null) current.ensurePush();
      else pushRequested = true;
    },
    attach: (real) => {
      if (current !== null) return;
      current = real.engine;
      currentTurnGames = real.turnGames;
      resolver.resolve(real.engine);
      for (const hook of [...hooks]) if (hooks.delete(hook)) hook(real.engine);
      if (wakeRequested) real.engine.wakeUploads();
      if (pushRequested) real.engine.ensurePush();
    },
    fail: (error) => {
      if (current === null) resolver.reject(error);
    },
  };
}

function createDeferredSqlClient(bridge: Bridge): SqlClient {
  return {
    connect: () => bridge.waitEngine().then((e) => e.db.connect()),
    disconnect: () => {
      const current = bridge.getCurrent();
      return current === null ? Promise.resolve() : current.db.disconnect();
    },
    query: <T extends Record<string, unknown>>(query: Sql<T>) => {
      const current = bridge.getCurrent();
      return current !== null
        ? current.db.query(query)
        : bridge.waitEngine().then((e) => e.db.query(query));
    },
    run: (query: Sql<unknown>) => {
      const current = bridge.getCurrent();
      return current !== null
        ? current.db.run(query)
        : bridge.waitEngine().then((e) => e.db.run(query));
    },
    runBatch: (statements: readonly Sql<unknown>[]) => {
      const current = bridge.getCurrent();
      if (current !== null) {
        return current.db.runBatch?.(statements) ?? Promise.resolve();
      }
      return bridge
        .waitEngine()
        .then((e) => e.db.runBatch?.(statements) ?? Promise.resolve());
    },
    transaction: (fn, mode) => {
      const current = bridge.getCurrent();
      return current !== null
        ? current.db.transaction(fn, mode)
        : bridge.waitEngine().then((e) => e.db.transaction(fn, mode));
    },
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => ({
      query: (params) =>
        bridge.waitEngine().then((e) => e.db.prepare(query).query(params)),
      run: (params) =>
        bridge.waitEngine().then((e) => e.db.prepare(query).run(params)),
    }),
  };
}

function createDeferredTurnGames(getGames: () => TurnGames | null): TurnGames {
  const requireGames = (): TurnGames => {
    const games = getGames();
    if (games === null) {
      throw new Error('TurnGames accessed before sync engine attachment');
    }
    return games;
  };
  return {
    get games() {
      return getGames()?.games ?? [];
    },
    forPosition: (position) => requireGames().forPosition(position),
    byId: (id) => requireGames().byId(id),
    turnsForPosition: (position) => requireGames().turnsForPosition(position),
    simulation: (id) => requireGames().simulation(id),
    forControl: (control) => requireGames().forControl(control),
    offers: (id, capability) => requireGames().offers(id, capability),
    capability: (id, capability) => requireGames().capability(id, capability),
  };
}

function deferredSource<T, Sub extends SnapshotSource<T>>(args: {
  readonly initial: T;
  readonly bridge: Bridge;
  readonly bind: (engine: SyncEngine) => Sub;
}): SnapshotSource<T> & {
  readonly readActive: () => Sub | null;
} {
  let active: Sub | null = null;
  let stopListening: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const forward = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const readActive = (): Sub | null => {
    const engine = args.bridge.getCurrent();
    if (active === null && engine !== null) active = args.bind(engine);
    return active;
  };
  const listen = (options?: QueryWatchOptions): (() => void) => {
    const open = readActive();
    if (open !== null) return open.subscribe(forward, options);
    return args.bridge.onAttach(() => {
      const opened = present(readActive(), 'read of the attached engine');
      stopListening = opened.subscribe(forward, options);
      if (hasChanged(args.initial, opened.getSnapshot())) forward();
    });
  };
  return {
    readActive,
    getSnapshot: () => {
      const open = readActive();
      return open !== null ? open.getSnapshot() : args.initial;
    },
    subscribe: (listener, options) => {
      listeners.add(listener);
      stopListening ??= listen(options);
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stopListening?.();
        stopListening = null;
      };
    },
  };
}

function deferredWatch<T>(
  bridge: Bridge,
  initial: T,
  bind: (engine: SyncEngine) => WatchSubscription<T>
): WatchSubscription<T> {
  const source = deferredSource({ initial, bridge, bind });
  return {
    getSnapshot: source.getSnapshot,
    getHydrated: () => source.readActive()?.getHydrated() ?? true,
    subscribe: source.subscribe,
  };
}

function createSubscriptionForwarders(bridge: Bridge) {
  const subscribeQuery: SyncEngine['subscribeQuery'] = (
    name,
    params,
    options
  ) => {
    let sub: ReturnType<SyncEngine['subscribeQuery']> | null = null;
    let unsubscribed = false;
    const unhook = bridge.onAttach((engine) => {
      if (!unsubscribed) sub = engine.subscribeQuery(name, params, options);
    });
    return {
      unsubscribe: () => {
        unsubscribed = true;
        unhook();
        sub?.unsubscribe();
      },
      waitForFirstSync: () =>
        bridge.waitEngine().then((engine) => {
          sub ??= engine.subscribeQuery(name, params, options);
          return sub.waitForFirstSync();
        }),
    };
  };

  const subscribeQueries: SyncEngine['subscribeQueries'] = (specs) => {
    let handle: ReturnType<SyncEngine['subscribeQueries']> | null = null;
    let unsubscribed = false;
    const unhook = bridge.onAttach((engine) => {
      if (!unsubscribed) handle = engine.subscribeQueries(specs);
    });
    return {
      ready: bridge.waitEngine().then((engine) => {
        if (unsubscribed) return false;
        handle ??= engine.subscribeQueries(specs);
        return handle.ready;
      }),
      unsubscribe: () => {
        unsubscribed = true;
        unhook();
        handle?.unsubscribe();
      },
    };
  };

  const registerMutationDrain: SyncEngine['registerMutationDrain'] = (
    drain
  ) => {
    let removeInner: (() => void) | null = null;
    let disposed = false;
    const unhook = bridge.onAttach((engine) => {
      if (!disposed) removeInner = engine.registerMutationDrain(drain);
    });
    return () => {
      disposed = true;
      unhook();
      removeInner?.();
    };
  };

  return { subscribeQuery, subscribeQueries, registerMutationDrain };
}

function createQueryAndOperationForwarders(bridge: Bridge) {
  const openQuery: SyncEngine['openQuery'] = (def, params) => {
    const bind = (real: SyncEngine) => real.openQuery(def, params);
    type State = ReturnType<ReturnType<typeof bind>['getSnapshot']>;
    const source = deferredSource<State, ReturnType<typeof bind>>({
      initial: { availability: 'reading' },
      bridge,
      bind,
    });
    return {
      getSnapshot: source.getSnapshot,
      subscribe: source.subscribe,
    };
  };

  const openOperation: SyncEngine['openOperation'] = (def, selection) => {
    const bind = (real: SyncEngine) => real.openOperation(def, selection);
    type State = ReturnType<ReturnType<typeof bind>['getSnapshot']>;
    const source = deferredSource<State, ReturnType<typeof bind>>({
      initial: null,
      bridge,
      bind,
    });
    return {
      getSnapshot: source.getSnapshot,
      subscribe: source.subscribe,
    };
  };

  return { openQuery, openOperation };
}

function forwardWithdrawal(
  bridge: Bridge
): NonNullable<SyncEngine['postWithdrawal']> {
  return async (request, signal) => {
    signal.throwIfAborted();
    const engine = bridge.getCurrent();
    if (!engine?.postWithdrawal)
      throw new Error('Cancellation is not available on this device.');
    return engine.postWithdrawal(request, signal);
  };
}

function createEngineMethods(
  bridge: ReturnType<typeof createBridge>,
  status: SyncStatusSubscription
): SyncEngine {
  return {
    db: createDeferredSqlClient(bridge),
    postWithdrawal: forwardWithdrawal(bridge),
    watch: <T extends Record<string, unknown>>(query: Sql<T>) =>
      deferredWatch<readonly T[]>(bridge, [], (real) => real.watch(query)),
    ...createQueryAndOperationForwarders(bridge),
    connect: () => bridge.waitEngine().then((real) => real.connect()),
    disconnect: () => {
      const current = bridge.getCurrent();
      return current === null ? Promise.resolve() : current.disconnect();
    },
    clearLocalData: (options) =>
      bridge.waitEngine().then((real) => real.clearLocalData(options)),
    waitForFirstSync: () =>
      bridge.waitEngine().then((real) => real.waitForFirstSync()),
    refreshQueries: (lists) => {
      const current = bridge.getCurrent();
      return current?.refreshQueries(lists) ?? Promise.resolve();
    },
    ...createSubscriptionForwarders(bridge),
    status,
    mutationOutcome: (mutationId) =>
      bridge.waitEngine().then((real) => real.mutationOutcome(mutationId)),
    mutationFeedback: (mutationName, scope) =>
      deferredWatch(bridge, [], (real) =>
        real.mutationFeedback(mutationName, scope)
      ),
    listRejections: () =>
      bridge.waitEngine().then((real) => real.listRejections()),
    unheardRefusals: () =>
      deferredWatch(bridge, [], (real) => real.unheardRefusals()),
    pendingMutationCount: () => {
      const current = bridge.getCurrent();
      return current === null
        ? Promise.resolve(0)
        : current.pendingMutationCount();
    },
    shareWaitingChanges: () =>
      bridge.getCurrent()?.shareWaitingChanges?.() ?? Promise.resolve(),
    blobs: {
      put: (source, options) =>
        bridge.waitEngine().then((real) => real.blobs.put(source, options)),
    },
    cancelUnacceptedMutation: (mutationId) =>
      bridge
        .waitEngine()
        .then((real) => real.cancelUnacceptedMutation(mutationId)),
    trackUploadRetry: (id, signal) =>
      bridge.getCurrent()?.trackUploadRetry?.(id, signal),
    wakeUploads: bridge.requestWake,
    ensurePush: bridge.requestPush,
  };
}

export function createDeferredSyncEngine(): DeferredSyncEngine {
  const bridge = createBridge();
  const statusSource = deferredSource({
    initial: BOOT_SYNC_STATUS,
    bridge,
    bind: (engine) => engine.status,
  });
  const status: SyncStatusSubscription = {
    getSnapshot: statusSource.getSnapshot,
    subscribe: (listener) =>
      statusSource.subscribe(() => listener(statusSource.getSnapshot())),
  };
  return {
    ready: {
      engine: createEngineMethods(bridge, status),
      turnGames: createDeferredTurnGames(bridge.getTurnGames),
    },
    attach: bridge.attach,
    fail: bridge.fail,
  };
}
