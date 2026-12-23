import type { BrokerToTabMessage, RpcRequest, RpcResponse } from './rpc';
import { responseTxId } from './rpc';

type OrphanedTxRequest = {
  readonly ownerPortId: string;
  readonly dbName: string;
};

type ActiveSlotTx = {
  readonly portId: string;
  readonly txId: string;
};

type PostToPort = (portId: string, message: BrokerToTabMessage) => void;

type TrackerState = {
  readonly orphanedTxRequests: Map<string, OrphanedTxRequest>;
  readonly activeTxByDb: Map<string, ActiveSlotTx>;
  readonly postToPort: PostToPort;
};

export type BrokerTxTracker = {
  readonly markOrphanedBegin: (
    forwardedId: string,
    ownerPortId: string,
    dbName: string
  ) => void;
  readonly clearOwner: (ownerPortId: string) => void;
  readonly clearDb: (dbName: string) => void;
  readonly clearAll: () => void;
  readonly onEndingRequest: (dbName: string, message: RpcRequest) => void;
  readonly onProxyLeft: (
    dbName: string,
    portId: string,
    ownerPortId: string | null
  ) => void;
  readonly handleOrphanedResponse: (
    ownerPortId: string,
    response: RpcResponse
  ) => boolean;
  readonly handleBeginResponse: (args: {
    readonly dbName: string;
    readonly ownerPortId: string;
    readonly callerPortId: string;
    readonly callerAttached: boolean;
    readonly response: RpcResponse;
  }) => boolean;
};

function payloadTxId(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null || !('txId' in payload)) {
    return undefined;
  }
  return typeof payload.txId === 'string' ? payload.txId : undefined;
}

function rollbackOrphaned(
  postToPort: PostToPort,
  ownerPortId: string,
  dbName: string,
  txId: string
): void {
  postToPort(ownerPortId, {
    id: `rollback_${txId}`,
    dbName,
    op: 'rollbackTx',
    payload: { txId },
  });
}

function deleteMatchingOrphans(
  orphans: Map<string, OrphanedTxRequest>,
  matches: (entry: OrphanedTxRequest) => boolean
): void {
  for (const [id, entry] of [...orphans]) {
    if (matches(entry)) orphans.delete(id);
  }
}

function consumeOrphanedResponse(
  state: TrackerState,
  ownerPortId: string,
  response: RpcResponse
): boolean {
  const orphaned = state.orphanedTxRequests.get(response.id);
  if (orphaned === undefined) return false;
  state.orphanedTxRequests.delete(response.id);
  const txId = responseTxId(response);
  if (orphaned.ownerPortId === ownerPortId && txId !== undefined) {
    rollbackOrphaned(state.postToPort, ownerPortId, orphaned.dbName, txId);
  }
  return true;
}

function recordOrRollbackBegin(
  state: TrackerState,
  args: Parameters<BrokerTxTracker['handleBeginResponse']>[0]
): boolean {
  const txId = responseTxId(args.response);
  if (txId === undefined) return false;
  if (!args.callerAttached) {
    rollbackOrphaned(state.postToPort, args.ownerPortId, args.dbName, txId);
    return true;
  }
  state.activeTxByDb.set(args.dbName, { portId: args.callerPortId, txId });
  return false;
}

export function createBrokerTxTracker(postToPort: PostToPort): BrokerTxTracker {
  const state: TrackerState = {
    orphanedTxRequests: new Map(),
    activeTxByDb: new Map(),
    postToPort,
  };
  return {
    markOrphanedBegin: (forwardedId, ownerPortId, dbName) => {
      state.orphanedTxRequests.set(forwardedId, { ownerPortId, dbName });
    },
    clearOwner: (ownerPortId) =>
      deleteMatchingOrphans(
        state.orphanedTxRequests,
        (entry) => entry.ownerPortId === ownerPortId
      ),
    clearDb: (dbName) => {
      state.activeTxByDb.delete(dbName);
      deleteMatchingOrphans(
        state.orphanedTxRequests,
        (entry) => entry.dbName === dbName
      );
    },
    clearAll: () => {
      state.orphanedTxRequests.clear();
      state.activeTxByDb.clear();
    },
    onEndingRequest: (dbName, message) => {
      if (message.op !== 'commitTx' && message.op !== 'rollbackTx') return;
      const active = state.activeTxByDb.get(dbName);
      if (active !== undefined && payloadTxId(message.payload) === active.txId)
        state.activeTxByDb.delete(dbName);
    },
    onProxyLeft: (dbName, portId, ownerPortId) => {
      const active = state.activeTxByDb.get(dbName);
      if (active === undefined || active.portId !== portId) return;
      state.activeTxByDb.delete(dbName);
      if (ownerPortId !== null)
        rollbackOrphaned(postToPort, ownerPortId, dbName, active.txId);
    },
    handleOrphanedResponse: (ownerPortId, response) =>
      consumeOrphanedResponse(state, ownerPortId, response),
    handleBeginResponse: (args) => recordOrRollbackBegin(state, args),
  };
}
