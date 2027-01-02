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
import { dependsOnGoodbye, mayAskNextOwner } from './next-owner';
import type {
  BrokerToTabMessage,
  DbChangedNotify,
  RpcRequest,
  RpcResponse,
} from './rpc';
import {
  HEARTBEAT_REAP_MS,
  LAST_LETTERS_MS,
  leaderLostError,
  OWNER_CLOSE_GRACE_MS,
  serializeError,
  untouched,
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
  readonly forwarded: RpcRequest;
  readonly isSent: boolean;
};

type Leaver = {
  readonly portId: string;
  readonly dbName: string;
  readonly saidGoodbye: boolean;
  readonly unsettled?: readonly string[] | undefined;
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
  readonly vanished: Set<string>;
  readonly liveness: BrokerLiveness | undefined;
};

function post(
  state: BrokerState,
  portId: string,
  message: BrokerToTabMessage
): void {
  try {
    state.ports.get(portId)?.postMessage(message);
  } catch {
    state.ports.delete(portId);
  }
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
      state.txTracker.clearAll();
      for (const [id, route] of [...state.pendingRoutes])
        rejectRoute(state, id, route, reason);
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
  if (slot.closeTimerId !== null) state.timers.clearTimeout(slot.closeTimerId);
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

function sendToOwner(
  state: BrokerState,
  id: string,
  route: Omit<PendingRoute, 'isSent'>
): void {
  const { ownerPortId, forwarded } = route;
  const isSent = !state.vanished.has(ownerPortId);
  state.pendingRoutes.set(id, { ...route, isSent });
  if (isSent) post(state, ownerPortId, forwarded);
}

function dropRoute(state: BrokerState, id: string, route: PendingRoute): void {
  const { fromPortId, ownerPortId, forwarded } = route;
  state.pendingRoutes.delete(id);
  if (forwarded.op === 'beginTx' && ownerPortId !== fromPortId)
    state.txTracker.markOrphanedBegin(id, ownerPortId, forwarded.dbName);
}

function rejectRoute(
  state: BrokerState,
  id: string,
  { fromPortId, requestId }: Pick<PendingRoute, 'fromPortId' | 'requestId'>,
  reason: string | Error
): void {
  state.pendingRoutes.delete(id);
  const error = serializeError(
    typeof reason === 'string' ? leaderLostError(reason) : reason
  );
  post(state, fromPortId, { id: requestId, ok: false, error });
}

function passOnRoutes(
  state: BrokerState,
  slot: DbSlot,
  { portId, dbName, saidGoodbye, unsettled }: Leaver
): boolean {
  let leftUnanswered = false;
  const { ownerPortId } = slot;
  for (const [id, route] of [...state.pendingRoutes]) {
    const { forwarded } = route;
    if (route.ownerPortId !== portId || forwarded.dbName !== dbName) continue;
    const wasUntouched =
      !route.isSent || (saidGoodbye && unsettled?.includes(id) === false);
    if (ownerPortId !== null && mayAskNextOwner(forwarded.op, wasUntouched)) {
      sendToOwner(state, id, { ...route, ownerPortId });
      continue;
    }
    const lost = leaderLostError('Database owner disconnected');
    rejectRoute(state, id, route, wasUntouched ? untouched(lost) : lost);
    leftUnanswered = true;
  }
  return leftUnanswered;
}

function releaseOwnerFromSlot(
  state: BrokerState,
  slot: DbSlot,
  leaver: Leaver
): void {
  const { portId, dbName, saidGoodbye, unsettled = [] } = leaver;
  state.txTracker.clearDb(dbName);
  if (state.forceReleaseWait?.pendingOwnerIds.has(portId) === true) {
    slot.ownerPortId = null;
  } else {
    promoteOwner(state, dbName, slot);
  }
  const leftUnanswered = passOnRoutes(state, slot, leaver);
  if (leftUnanswered || unsettled.length > 0 || !saidGoodbye) {
    fanoutDbChanged(state, portId, { type: 'db-changed', dbName });
  }
}

function releasePortFromDb(state: BrokerState, leaver: Leaver): void {
  const { portId, dbName } = leaver;
  const slot = state.slots.get(dbName);
  if (slot === undefined || !slot.portIds.has(portId)) return;
  const wasOwner = slot.ownerPortId === portId;
  slot.portIds.delete(portId);
  slot.refCount = Math.max(0, slot.refCount - 1);
  for (const [id, route] of [...state.pendingRoutes])
    if (route.fromPortId === portId && route.forwarded.dbName === dbName)
      dropRoute(state, id, route);
  if (wasOwner) releaseOwnerFromSlot(state, slot, leaver);
  else state.txTracker.onProxyLeft(dbName, portId, slot.ownerPortId);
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
  if (state.liveness(lock, () => pageVanished(state, portId)))
    state.lockWatched.add(portId);
}

function pageVanished(state: BrokerState, portId: string): void {
  const isGoodbyeMissed = [...state.pendingRoutes.values()].some(
    ({ ownerPortId, forwarded }) =>
      ownerPortId === portId && dependsOnGoodbye(forwarded.op)
  );
  if (!isGoodbyeMissed) {
    detachPort(state, portId);
    return;
  }
  state.vanished.add(portId);
  state.timers.setTimeout(() => detachPort(state, portId), LAST_LETTERS_MS);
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
  const { dbName, payload } = request;
  const release = () => {
    releasePortFromDb(state, {
      portId,
      dbName,
      saidGoodbye: true,
      unsettled: payload.unsettled,
    });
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
  const { op, dbName } = route.forwarded;
  if (
    op === 'beginTx' &&
    state.txTracker.handleBeginResponse({
      dbName,
      ownerPortId: portId,
      callerPortId: route.fromPortId,
      callerAttached: isCallerInSlot(state, dbName, route.fromPortId),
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
    if (state.ports.has(portId)) void handleConnect(state, portId, message);
    return;
  }
  if (isOpRequest(message, 'disconnect')) {
    handleDisconnect(state, portId, message);
    return;
  }
  state.txTracker.onEndingRequest(message.dbName, message);
  const ownerPortId = state.slots.get(message.dbName)?.ownerPortId ?? null;
  const id = JSON.stringify([portId, message.id]);
  const forwarded = { ...message, id, from: portId };
  const route = { fromPortId: portId, requestId: message.id, forwarded };
  if (ownerPortId === null) {
    rejectRoute(state, id, route, 'No database owner');
    return;
  }
  sendToOwner(state, id, { ...route, ownerPortId });
}

function handleBrokerMessage(
  state: BrokerState,
  portId: string,
  message: unknown
): void {
  if (state.ports.has(portId)) state.lastSeen.set(portId, state.timers.now());
  if (isDbChanged(message)) {
    const { goodbye, ...news } = message;
    fanoutDbChanged(state, portId, news);
    if (goodbye !== undefined)
      releasePortFromDb(state, {
        portId,
        dbName: news.dbName,
        saidGoodbye: true,
        unsettled: goodbye.unsettled,
      });
    return;
  }
  if (isRpcResponse(message)) {
    routeOwnerResponse(state, portId, message);
    return;
  }
  if (isRpcRequest(message)) handleRpcRequest(state, portId, message);
  else if (isForceReleaseAllMessage(message))
    handleForceReleaseAll(state, portId, message);
}

function detachPort(state: BrokerState, portId: string): void {
  for (const dbName of [...state.slots.keys()]) {
    releasePortFromDb(state, { portId, dbName, saidGoodbye: false });
  }
  state.txTracker.clearOwner(portId);
  for (const [id, route] of [...state.pendingRoutes])
    if (route.fromPortId === portId) dropRoute(state, id, route);
    else if (route.ownerPortId === portId)
      rejectRoute(state, id, route, 'Database owner disconnected');
  state.ports.delete(portId);
  state.lastSeen.delete(portId);
  state.lockWatched.delete(portId);
  state.vanished.delete(portId);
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
    vanished: new Set(),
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
