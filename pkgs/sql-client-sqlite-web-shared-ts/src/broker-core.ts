import {
  beginForceRelease,
  consumeForceReleaseAck,
  type ForceReleaseHost,
  type ForceReleaseWait,
  stopWaitingForOwner,
} from './broker-force-release';
import {
  isDbChanged,
  isForceReleaseAllMessage,
  isOpRequest,
  isRpcRequest,
  isRpcResponse,
} from './broker-message-guards';
import {
  type BrokerTxTracker,
  createBrokerTxTracker,
} from './broker-tx-tracker';
import type {
  BrokerToTabMessage,
  DbChangedNotify,
  RpcOp,
  RpcRequest,
  RpcResponse,
} from './rpc';
import {
  HEARTBEAT_REAP_MS,
  leaderLostError,
  OWNER_CLOSE_GRACE_MS,
  serializeError,
} from './rpc';

export type BrokerPort = {
  readonly id: string;
  postMessage: (message: BrokerToTabMessage) => void;
  close?: () => void;
};

export type DbSlot = {
  ownerPortId: string | null;
  refCount: number;
  readonly portIds: Set<string>;
  closeTimerId: unknown | null;
};

export type BrokerTimers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  now: () => number;
};

export type BrokerLiveness = (lock: string, gone: () => void) => boolean;

export type BrokerCore = {
  attachPort: (port: BrokerPort) => void;
  detachPort: (portId: string) => void;
  handleMessage: (portId: string, message: unknown) => void;
  tickHeartbeatReaper: () => void;
  getSlot: (dbName: string) => DbSlot | undefined;
  getPortLastSeen: (portId: string) => number | undefined;
  forceReleaseAll: () => void;
};

type PendingRoute = {
  readonly fromPortId: string;
  readonly ownerPortId: string;
  readonly requestId: string;
  readonly dbName: string;
  readonly op: RpcOp;
};

type BrokerState = {
  readonly ports: Map<string, BrokerPort>;
  readonly lastSeen: Map<string, number>;
  readonly slots: Map<string, DbSlot>;
  readonly connectChains: Map<string, Promise<DbSlot>>;
  readonly pendingRoutes: Map<string, PendingRoute>;
  readonly txTracker: BrokerTxTracker;
  forceReleaseWait: ForceReleaseWait | null;
  readonly timers: BrokerTimers;
  readonly lockWatched: Set<string>;
  readonly liveness: BrokerLiveness | undefined;
};

function post(
  state: BrokerState,
  portId: string,
  message: BrokerToTabMessage
): void {
  state.ports.get(portId)?.postMessage(message);
}

function forceReleaseHost(state: BrokerState): ForceReleaseHost {
  return {
    slots: state.slots,
    connectChains: state.connectChains,
    timers: state.timers,
    txTracker: state.txTracker,
    get forceReleaseWait() {
      return state.forceReleaseWait;
    },
    set forceReleaseWait(wait) {
      state.forceReleaseWait = wait;
    },
    post: (portId, message) => post(state, portId, message),
    rejectAllRoutes: (reason) => {
      rejectPendingRoutes(state, { rejectAll: true, reason });
    },
  };
}

function getOrCreateSlot(state: BrokerState, dbName: string): DbSlot {
  const existing = state.slots.get(dbName);
  if (existing !== undefined) return existing;
  const slot: DbSlot = {
    ownerPortId: null,
    refCount: 0,
    portIds: new Set(),
    closeTimerId: null,
  };
  state.slots.set(dbName, slot);
  return slot;
}

function scheduleClose(state: BrokerState, dbName: string, slot: DbSlot): void {
  if (slot.closeTimerId !== null) {
    state.timers.clearTimeout(slot.closeTimerId);
  }
  slot.closeTimerId = state.timers.setTimeout(() => {
    if (state.slots.get(dbName) !== slot || slot.refCount > 0) return;
    const ownerId = slot.ownerPortId;
    if (ownerId !== null) {
      post(state, ownerId, {
        id: `release_${dbName}`,
        dbName,
        op: 'releaseOwner',
        payload: {},
      });
    }
    state.slots.delete(dbName);
    state.connectChains.delete(dbName);
    state.txTracker.clearDb(dbName);
  }, OWNER_CLOSE_GRACE_MS);
}

function promoteOwner(state: BrokerState, dbName: string, slot: DbSlot): void {
  const next = [...slot.portIds].find((id) => id !== slot.ownerPortId);
  slot.ownerPortId = next ?? null;
  if (next === undefined) return;
  post(state, next, {
    id: `become_${dbName}`,
    dbName,
    op: 'becomeOwner',
    payload: {},
  });
}

function releaseProxyRoutes(
  state: BrokerState,
  portId: string,
  dbName: string
): void {
  for (const [id, route] of [...state.pendingRoutes]) {
    if (route.fromPortId !== portId || route.dbName !== dbName) continue;
    state.pendingRoutes.delete(id);
    if (route.op === 'beginTx' && route.ownerPortId !== portId) {
      state.txTracker.markOrphanedBegin(id, route.ownerPortId, route.dbName);
    }
  }
}

function releaseOwnerFromSlot(
  state: BrokerState,
  slot: DbSlot,
  args: {
    readonly portId: string;
    readonly dbName: string;
    readonly saidGoodbye: boolean;
  }
): void {
  const { portId, dbName, saidGoodbye } = args;
  state.txTracker.clearDb(dbName);
  if (state.forceReleaseWait?.pendingOwnerIds.has(portId) === true) {
    slot.ownerPortId = null;
  } else {
    promoteOwner(state, dbName, slot);
  }
  const leftUnanswered = rejectPendingRoutes(state, {
    deadPortId: portId,
    reason: 'Database owner disconnected',
  });
  if (leftUnanswered || !saidGoodbye) {
    fanoutDbChanged(state, portId, { type: 'db-changed', dbName });
  }
}

function releasePortFromDb(
  state: BrokerState,
  portId: string,
  dbName: string,
  saidGoodbye: boolean
): void {
  const slot = state.slots.get(dbName);
  if (slot === undefined || !slot.portIds.has(portId)) return;
  const wasOwner = slot.ownerPortId === portId;
  slot.portIds.delete(portId);
  slot.refCount = Math.max(0, slot.refCount - 1);
  if (wasOwner) {
    releaseOwnerFromSlot(state, slot, { portId, dbName, saidGoodbye });
  } else {
    releaseProxyRoutes(state, portId, dbName);
    state.txTracker.onProxyLeft(dbName, portId, slot.ownerPortId);
  }
  if (slot.refCount === 0) scheduleClose(state, dbName, slot);
  if (wasOwner) stopWaitingForOwner(forceReleaseHost(state), portId);
}

function watchPortLiveness(
  state: BrokerState,
  portId: string,
  lock: string | undefined
): void {
  if (lock === undefined || state.liveness === undefined) return;
  if (state.lockWatched.has(portId) || !state.ports.has(portId)) return;
  if (state.liveness(lock, () => detachPort(state, portId)))
    state.lockWatched.add(portId);
}

async function handleConnect(
  state: BrokerState,
  portId: string,
  request: RpcRequest<'connect'>
): Promise<void> {
  watchPortLiveness(state, portId, request.payload.liveness);
  const chain =
    state.connectChains.get(request.dbName) ??
    Promise.resolve(getOrCreateSlot(state, request.dbName));
  const next = chain.then((slot) => {
    if (slot.closeTimerId !== null) {
      state.timers.clearTimeout(slot.closeTimerId);
      slot.closeTimerId = null;
    }
    slot.portIds.add(portId);
    slot.refCount += 1;
    let role: 'owner' | 'proxy' = 'proxy';
    if (slot.ownerPortId === null) {
      slot.ownerPortId = portId;
      role = 'owner';
    }
    post(state, portId, {
      id: request.id,
      ok: true,
      result: { role },
    });
    return slot;
  });
  state.connectChains.set(request.dbName, next);
  await next;
}

function handleDisconnect(
  state: BrokerState,
  portId: string,
  request: RpcRequest<'disconnect'>
): void {
  const release = () => {
    releasePortFromDb(state, portId, request.dbName, true);
    post(state, portId, { id: request.id, ok: true, result: null });
  };
  const chain = state.connectChains.get(request.dbName);
  if (
    chain === undefined ||
    state.slots.get(request.dbName)?.portIds.has(portId)
  ) {
    release();
    return;
  }
  const next = chain.then((slot) => {
    release();
    return slot;
  });
  state.connectChains.set(request.dbName, next);
}

function routeToOwner(
  state: BrokerState,
  fromPortId: string,
  request: RpcRequest
): void {
  const slot = state.slots.get(request.dbName);
  const ownerId = slot?.ownerPortId ?? null;
  if (ownerId === null || slot === undefined) {
    post(state, fromPortId, {
      id: request.id,
      ok: false,
      error: serializeError(leaderLostError('No database owner')),
    });
    return;
  }
  post(state, ownerId, { ...request, from: fromPortId });
}

function fanoutDbChanged(
  state: BrokerState,
  fromPortId: string,
  message: DbChangedNotify
): void {
  const slot = state.slots.get(message.dbName);
  if (slot === undefined) return;
  for (const id of slot.portIds) {
    if (id === fromPortId || id === message.origin) continue;
    post(state, id, message);
  }
}

function isCallerInSlot(
  state: BrokerState,
  dbName: string,
  portId: string
): boolean {
  const slot = state.slots.get(dbName);
  return (
    state.ports.has(portId) && slot !== undefined && slot.portIds.has(portId)
  );
}

function routeOwnerResponse(
  state: BrokerState,
  portId: string,
  response: RpcResponse
): void {
  if (consumeForceReleaseAck(forceReleaseHost(state), portId, response)) return;
  if (state.txTracker.handleOrphanedResponse(portId, response)) return;
  const route = state.pendingRoutes.get(response.id);
  if (route === undefined || route.ownerPortId !== portId) return;
  state.pendingRoutes.delete(response.id);
  if (
    route.op === 'beginTx' &&
    state.txTracker.handleBeginResponse({
      dbName: route.dbName,
      ownerPortId: portId,
      callerPortId: route.fromPortId,
      callerAttached: isCallerInSlot(state, route.dbName, route.fromPortId),
      response,
    })
  ) {
    return;
  }
  post(state, route.fromPortId, { ...response, id: route.requestId });
}

function handleForceReleaseAll(
  state: BrokerState,
  portId: string,
  message: { readonly id?: string }
): void {
  beginForceRelease(
    forceReleaseHost(state),
    portId,
    typeof message.id === 'string' ? message.id : 'force-release-all'
  );
}

function rejoin(state: BrokerState, portId: string, dbName: string): void {
  if (!state.ports.has(portId)) return;
  const slot = getOrCreateSlot(state, dbName);
  if (slot.portIds.has(portId)) return;
  slot.portIds.add(portId);
  slot.refCount += 1;
  if (slot.ownerPortId === null) promoteOwner(state, dbName, slot);
  post(state, portId, { type: 'db-changed', dbName });
}

function handleRpcRequest(
  state: BrokerState,
  portId: string,
  message: RpcRequest
): void {
  if (message.op === 'heartbeat') {
    rejoin(state, portId, message.dbName);
    post(state, portId, { id: message.id, ok: true, result: null });
    return;
  }
  if (isOpRequest(message, 'connect')) {
    void handleConnect(state, portId, message);
    return;
  }
  if (isOpRequest(message, 'disconnect')) {
    handleDisconnect(state, portId, message);
    return;
  }
  state.txTracker.onEndingRequest(message.dbName, message);
  const ownerId = state.slots.get(message.dbName)?.ownerPortId ?? null;
  if (ownerId !== null) {
    const forwardedId = JSON.stringify([portId, message.id]);
    state.pendingRoutes.set(forwardedId, {
      fromPortId: portId,
      ownerPortId: ownerId,
      requestId: message.id,
      dbName: message.dbName,
      op: message.op,
    });
    routeToOwner(state, portId, { ...message, id: forwardedId });
    return;
  }
  routeToOwner(state, portId, message);
}

function handleBrokerMessage(
  state: BrokerState,
  portId: string,
  message: unknown
): void {
  state.lastSeen.set(portId, state.timers.now());
  if (isDbChanged(message)) {
    fanoutDbChanged(state, portId, message);
    return;
  }
  if (isRpcResponse(message)) {
    routeOwnerResponse(state, portId, message);
    return;
  }
  if (!isRpcRequest(message)) {
    if (isForceReleaseAllMessage(message)) {
      handleForceReleaseAll(state, portId, message);
    }
    return;
  }
  handleRpcRequest(state, portId, message);
}

function clearTrackedOrphans(
  state: BrokerState,
  opts: { readonly deadPortId?: string; readonly rejectAll?: boolean }
): void {
  if (opts.rejectAll === true) state.txTracker.clearAll();
  else if (opts.deadPortId !== undefined)
    state.txTracker.clearOwner(opts.deadPortId);
}

function rejectPendingRoutes(
  state: BrokerState,
  opts: {
    readonly deadPortId?: string;
    readonly rejectAll?: boolean;
    readonly reason: string;
  }
): boolean {
  clearTrackedOrphans(state, opts);
  let leftUnanswered = false;
  const error = serializeError(leaderLostError(opts.reason));
  for (const [id, route] of [...state.pendingRoutes]) {
    const ownerDead =
      opts.rejectAll === true || route.ownerPortId === opts.deadPortId;
    const fromDead = route.fromPortId === opts.deadPortId;
    if (!ownerDead && !fromDead) continue;
    state.pendingRoutes.delete(id);
    if (fromDead && !ownerDead && route.op === 'beginTx') {
      state.txTracker.markOrphanedBegin(id, route.ownerPortId, route.dbName);
    }
    if (ownerDead && !fromDead) {
      leftUnanswered = true;
      post(state, route.fromPortId, { id: route.requestId, ok: false, error });
    }
  }
  return leftUnanswered;
}

function detachPort(state: BrokerState, portId: string): void {
  for (const dbName of [...state.slots.keys()]) {
    releasePortFromDb(state, portId, dbName, false);
  }
  rejectPendingRoutes(state, {
    deadPortId: portId,
    reason: 'Database owner disconnected',
  });
  state.ports.delete(portId);
  state.lastSeen.delete(portId);
  state.lockWatched.delete(portId);
}

export function createBrokerCore(
  timers: BrokerTimers,
  liveness?: BrokerLiveness
): BrokerCore {
  const ports = new Map<string, BrokerPort>();
  const state: BrokerState = {
    ports,
    lastSeen: new Map(),
    slots: new Map(),
    connectChains: new Map(),
    pendingRoutes: new Map(),
    txTracker: createBrokerTxTracker((portId, message) => {
      ports.get(portId)?.postMessage(message);
    }),
    forceReleaseWait: null,
    timers,
    lockWatched: new Set(),
    liveness,
  };
  return {
    attachPort: (port) => {
      state.ports.set(port.id, port);
      state.lastSeen.set(port.id, timers.now());
    },
    detachPort: (portId) => detachPort(state, portId),
    handleMessage: (portId, message) =>
      handleBrokerMessage(state, portId, message),
    tickHeartbeatReaper: () => {
      const now = timers.now();
      for (const [portId, seen] of state.lastSeen) {
        if (state.lockWatched.has(portId)) continue;
        if (now - seen < HEARTBEAT_REAP_MS) continue;
        detachPort(state, portId);
      }
    },
    getSlot: (dbName) => state.slots.get(dbName),
    getPortLastSeen: (portId) => state.lastSeen.get(portId),
    forceReleaseAll: () =>
      beginForceRelease(forceReleaseHost(state), null, null),
  };
}
