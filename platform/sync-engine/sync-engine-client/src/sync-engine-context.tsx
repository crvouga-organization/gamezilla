import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import type { SyncEngineStatus } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  type Accessor,
  createContext,
  createMemo,
  type ParentProps,
  untrack,
  useContext,
} from 'solid-js';
import type { SyncEngine } from './sync-engine-port';

type EngineBinding = {
  readonly engine: SyncEngine;
  readonly api: SyncEngineApi;
};

const EngineContext = createContext<EngineBinding | null>(null);

const PaintGateContext = createContext<Accessor<boolean>>(() => true);

export function SyncEngineProvider(props: ParentProps<{ value: SyncEngine }>) {
  const engine = untrack(() => props.value);
  const api = bindEngine(engine, useContext(PaintGateContext));
  return (
    <EngineContext value={{ engine, api }}>{props.children}</EngineContext>
  );
}

export function SyncEnginePaintGateProvider(
  props: ParentProps<{ ready: Accessor<boolean> }>
) {
  const ready = untrack(() => props.ready);
  return <PaintGateContext value={ready}>{props.children}</PaintGateContext>;
}

function useEngineBinding(): EngineBinding {
  const binding = useContext(EngineContext);
  if (binding === null) {
    throw new Error(
      'useSyncEngine: provider missing — mount inside SyncEngineProvider'
    );
  }
  return binding;
}

export function useSyncEngineInstance(): SyncEngine {
  return useEngineBinding().engine;
}

export type SyncEngineApi = Omit<SyncEngine, 'status'> & {
  readonly status: Accessor<SyncEngineStatus>;
  readonly getStatus: () => SyncEngineStatus;
  readonly paintReady: Accessor<boolean>;
};

export function useSyncEngine(): SyncEngineApi {
  const { api } = useEngineBinding();
  const paintReady = useContext(PaintGateContext);
  return api.paintReady === paintReady ? api : { ...api, paintReady };
}

function bindEngine(
  engine: SyncEngine,
  paintReady: Accessor<boolean>
): SyncEngineApi {
  const statusSignal = createMemo(
    () => createSubscriptionSignal(engine.status),
    {
      lazy: true,
    }
  );
  return {
    db: engine.db,
    postWithdrawal: engine.postWithdrawal,
    watch: engine.watch.bind(engine),
    openQuery: (def, params) => engine.openQuery(def, params),
    connect: () => engine.connect(),
    disconnect: () => engine.disconnect(),
    clearLocalData: (options) => engine.clearLocalData(options),
    waitForFirstSync: () => engine.waitForFirstSync(),
    refreshQueries: (lists) => engine.refreshQueries(lists),
    subscribeQuery: engine.subscribeQuery,
    subscribeQueries: engine.subscribeQueries,
    openOperation: (def, selection) => engine.openOperation(def, selection),
    mutationOutcome: (mutationId) => engine.mutationOutcome(mutationId),
    mutationFeedback: (mutationName, scope) =>
      engine.mutationFeedback(mutationName, scope),
    listRejections: () => engine.listRejections(),
    unheardRefusals: () => engine.unheardRefusals(),
    pendingMutationCount: () => engine.pendingMutationCount(),
    shareWaitingChanges: engine.shareWaitingChanges,
    blobs: engine.blobs,
    cancelUnacceptedMutation: (mutationId) =>
      engine.cancelUnacceptedMutation(mutationId),
    wakeUploads: engine.wakeUploads,
    registerMutationDrain: engine.registerMutationDrain,
    ensurePush: engine.ensurePush,
    status: () => statusSignal()(),
    getStatus: () => engine.status.getSnapshot(),
    paintReady,
  };
}
