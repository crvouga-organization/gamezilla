import { isPlainRecord } from '@platform/message-shared/message';
import type {
  EndpointId,
  FlowKey,
  Network,
  NetworkFaults,
} from '@platform/test-runtime-shared/network-state';
import { RELIABLE_NETWORK } from '@platform/test-runtime-shared/network-state';
import type { Scheduler as VirtualScheduler } from '@platform/test-runtime-shared/scheduler';
import type { ConnectionFrames } from './connection-frames';
import { createConnectionFrames } from './connection-frames';
import type { NetEffect } from './net-effect';
import { createNetEffect } from './net-effect';

export type RoomFaultProfile = {
  readonly latencyMeanMs: number;
  readonly latencyJitterMs: number;
  readonly dropProbability: number;
  readonly reorderProbability?: number;
  readonly duplicateProbability?: number;
};

export const MILD_ROOM_FAULTS: RoomFaultProfile = {
  latencyMeanMs: 5,
  latencyJitterMs: 5,
  dropProbability: 0.02,
};

type RoomNetLinkState = 'ok' | 'hold' | 'down';

type RoomNetDirectionalState = {
  readonly toServer?: RoomNetLinkState;
  readonly toClient?: RoomNetLinkState;
};

export type RoomNetSetArg =
  | RoomNetLinkState
  | RoomFaultProfile
  | RoomNetDirectionalState;

export type RoomNetDirection = 'toServer' | 'toClient';

export type RoomNetEffect = NetEffect;

export type RoomDelivery = 'socket' | 'datagram';

export type RoomServerIngress = {
  readonly connectionId: string;
  readonly identity: string;
  readonly payload: unknown;
};

export function roomNetKey(
  clientKey: string,
  direction: RoomNetDirection
): FlowKey {
  return `${clientKey}\0${direction}`;
}

export const ROOM_SERVER_ENDPOINT: EndpointId = 'room:server';

export function roomClientEndpoint(clientKey: string): EndpointId {
  return `room:client:${clientKey}`;
}

function isFaultProfile(v: RoomNetSetArg): v is RoomFaultProfile {
  return typeof v === 'object' && v !== null && 'latencyMeanMs' in v;
}

function isDirectional(v: RoomNetSetArg): v is RoomNetDirectionalState {
  return (
    typeof v === 'object' &&
    v !== null &&
    !('latencyMeanMs' in v) &&
    ('toServer' in v || 'toClient' in v)
  );
}

export function toKernelFaults(f: RoomFaultProfile): NetworkFaults {
  const reorderP = f.reorderProbability ?? 0;
  return {
    latencyMeanMs: f.latencyMeanMs,
    latencyJitterMs: f.latencyJitterMs,
    dropProbability: f.dropProbability,
    duplicateProbability: f.duplicateProbability ?? 0,
    reorderWindowMs: reorderP > 0 ? 20 : 0,
    partitionProbability: 0,
    healProbability: 0,
  };
}

type LinkSnapshot = {
  readonly shared: RoomNetLinkState;
  readonly toServer: RoomNetLinkState | undefined;
  readonly toClient: RoomNetLinkState | undefined;
  readonly faults: RoomFaultProfile | undefined;
};

type RoomNetMaps = {
  readonly link: Map<string, RoomNetLinkState>;
  readonly dirToServer: Map<string, RoomNetLinkState>;
  readonly dirToClient: Map<string, RoomNetLinkState>;
  readonly nodeFaults: Map<string, RoomFaultProfile>;
};

type RoomNetCtx = RoomNetMaps & {
  readonly kernel: Network;
  readonly now: () => number;
  readonly healthy: NetworkFaults;
  readonly frames: ConnectionFrames | null;
};

export type HarnessRoomNetwork = {
  readonly registerServer: (
    deliver: (msg: RoomServerIngress) => void | Promise<void>
  ) => void;
  readonly registerClient: (
    clientKey: string,
    deliver: (payload: unknown) => void | Promise<void>
  ) => void;
  readonly unregisterClient: (clientKey: string) => void;
  readonly sendToServer: (clientKey: string, msg: RoomServerIngress) => void;
  readonly sendToClient: (clientKey: string, payload: unknown) => void;
  readonly setDefaultFaults: (faults: RoomFaultProfile) => void;
  readonly set: (clientKey: string, next: RoomNetSetArg) => RoomNetEffect;
  readonly restoreAllNetwork: () => void;
  readonly linkState: (clientKey: string) => RoomNetLinkState;
  readonly impaired: (clientKey: string) => boolean;
  readonly down: (clientKey: string) => boolean;
  readonly lostMessages: (clientKey: string) => boolean;
  readonly silentFor: (clientKey: string, ms: number) => boolean;
  readonly reachable: (clientKey: string) => boolean;
  readonly heldSummary: () => readonly string[];
  readonly pendingCount: () => number;
  readonly netPendingCount: () => number;
};

export type RoomHarnessNet = {
  readonly set: (next: RoomNetSetArg) => RoomNetEffect;
  readonly state: () => RoomNetLinkState;
  readonly impaired: () => boolean;
  readonly down: () => boolean;
  readonly silent: () => boolean;
};

function linkStateOf(ctx: RoomNetCtx, clientKey: string): RoomNetLinkState {
  return ctx.link.get(clientKey) ?? 'ok';
}

function effectiveLink(
  ctx: RoomNetCtx,
  clientKey: string,
  direction: RoomNetDirection
): RoomNetLinkState {
  const dirMap = direction === 'toServer' ? ctx.dirToServer : ctx.dirToClient;
  return dirMap.get(clientKey) ?? linkStateOf(ctx, clientKey);
}

function applyKeyFaults(
  ctx: RoomNetCtx,
  clientKey: string,
  faults: RoomFaultProfile | undefined
): void {
  for (const direction of ['toServer', 'toClient'] as const) {
    const key = roomNetKey(clientKey, direction);
    if (faults === undefined) ctx.kernel.clearFaults(key);
    else ctx.kernel.setFaults(toKernelFaults(faults), key);
  }
}

function dropHeldWithoutDeliver(ctx: RoomNetCtx, clientKey: string): void {
  const client = roomClientEndpoint(clientKey);
  ctx.kernel.partition(client, ROOM_SERVER_ENDPOINT);
  ctx.kernel.release(roomNetKey(clientKey, 'toServer'));
  ctx.kernel.release(roomNetKey(clientKey, 'toClient'));
}

function releaseDirs(ctx: RoomNetCtx, clientKey: string): void {
  ctx.kernel.release(roomNetKey(clientKey, 'toServer'));
  ctx.kernel.release(roomNetKey(clientKey, 'toClient'));
}

function clearDirOverrides(ctx: RoomNetCtx, clientKey: string): void {
  ctx.dirToServer.delete(clientKey);
  ctx.dirToClient.delete(clientKey);
}

function syncHoldFromLink(ctx: RoomNetCtx, clientKey: string): void {
  for (const direction of ['toServer', 'toClient'] as const) {
    const key = roomNetKey(clientKey, direction);
    if (effectiveLink(ctx, clientKey, direction) === 'hold') {
      ctx.kernel.hold(key);
    } else {
      ctx.kernel.release(key);
    }
  }
}

function syncPartitionFromLink(ctx: RoomNetCtx, clientKey: string): void {
  const client = roomClientEndpoint(clientKey);
  const down =
    effectiveLink(ctx, clientKey, 'toServer') === 'down' ||
    effectiveLink(ctx, clientKey, 'toClient') === 'down' ||
    linkStateOf(ctx, clientKey) === 'down';
  if (down) ctx.kernel.partition(client, ROOM_SERVER_ENDPOINT);
  else ctx.kernel.heal(client, ROOM_SERVER_ENDPOINT);
}

function snapshotOf(ctx: RoomNetCtx, clientKey: string): LinkSnapshot {
  return {
    shared: linkStateOf(ctx, clientKey),
    toServer: ctx.dirToServer.get(clientKey),
    toClient: ctx.dirToClient.get(clientKey),
    faults: ctx.nodeFaults.get(clientKey),
  };
}

function applySnapshot(
  ctx: RoomNetCtx,
  clientKey: string,
  snap: LinkSnapshot
): void {
  ctx.link.set(clientKey, snap.shared);
  if (snap.toServer === undefined) ctx.dirToServer.delete(clientKey);
  else ctx.dirToServer.set(clientKey, snap.toServer);
  if (snap.toClient === undefined) ctx.dirToClient.delete(clientKey);
  else ctx.dirToClient.set(clientKey, snap.toClient);
  if (snap.faults === undefined) {
    ctx.nodeFaults.delete(clientKey);
    applyKeyFaults(ctx, clientKey, undefined);
  } else {
    ctx.nodeFaults.set(clientKey, snap.faults);
    applyKeyFaults(ctx, clientKey, snap.faults);
  }
  syncPartitionFromLink(ctx, clientKey);
  syncHoldFromLink(ctx, clientKey);
}

function applyFaultProfile(
  ctx: RoomNetCtx,
  clientKey: string,
  next: RoomFaultProfile
): void {
  ctx.nodeFaults.set(clientKey, next);
  ctx.link.set(clientKey, 'ok');
  clearDirOverrides(ctx, clientKey);
  applyKeyFaults(ctx, clientKey, next);
  syncPartitionFromLink(ctx, clientKey);
  releaseDirs(ctx, clientKey);
}

function applyDirectional(
  ctx: RoomNetCtx,
  clientKey: string,
  next: RoomNetDirectionalState
): void {
  if (next.toServer !== undefined) {
    ctx.dirToServer.set(clientKey, next.toServer);
    if (next.toServer === 'down') dropHeldWithoutDeliver(ctx, clientKey);
  }
  if (next.toClient !== undefined) {
    ctx.dirToClient.set(clientKey, next.toClient);
    if (next.toClient === 'down') dropHeldWithoutDeliver(ctx, clientKey);
  }
  syncPartitionFromLink(ctx, clientKey);
  syncHoldFromLink(ctx, clientKey);
}

function applyLinkState(
  ctx: RoomNetCtx,
  clientKey: string,
  next: RoomNetLinkState
): void {
  if (next === 'ok') {
    ctx.link.set(clientKey, 'ok');
    clearDirOverrides(ctx, clientKey);
    ctx.nodeFaults.delete(clientKey);
    applyKeyFaults(ctx, clientKey, undefined);
    ctx.kernel.heal(roomClientEndpoint(clientKey), ROOM_SERVER_ENDPOINT);
    releaseDirs(ctx, clientKey);
    return;
  }
  if (next === 'hold') {
    ctx.link.set(clientKey, 'hold');
    syncHoldFromLink(ctx, clientKey);
    return;
  }
  ctx.link.set(clientKey, 'down');
  dropHeldWithoutDeliver(ctx, clientKey);
  syncPartitionFromLink(ctx, clientKey);
}

function applySet(
  ctx: RoomNetCtx,
  clientKey: string,
  next: RoomNetSetArg
): void {
  if (isFaultProfile(next)) {
    applyFaultProfile(ctx, clientKey, next);
    return;
  }
  if (isDirectional(next)) {
    applyDirectional(ctx, clientKey, next);
    return;
  }
  applyLinkState(ctx, clientKey, next);
}

function isImpaired(ctx: RoomNetCtx, clientKey: string): boolean {
  const snap = snapshotOf(ctx, clientKey);
  return (
    snap.shared !== 'ok' ||
    (snap.toServer !== undefined && snap.toServer !== 'ok') ||
    (snap.toClient !== undefined && snap.toClient !== 'ok') ||
    snap.faults !== undefined
  );
}

function isDown(ctx: RoomNetCtx, clientKey: string): boolean {
  return (
    linkStateOf(ctx, clientKey) === 'down' ||
    effectiveLink(ctx, clientKey, 'toServer') === 'down' ||
    effectiveLink(ctx, clientKey, 'toClient') === 'down'
  );
}

function isRoomServerIngress(value: unknown): value is RoomServerIngress {
  return (
    isPlainRecord(value) &&
    typeof value['connectionId'] === 'string' &&
    typeof value['identity'] === 'string' &&
    'payload' in value
  );
}

const DIRECTIONS = ['toServer', 'toClient'] as const;

function transmit(
  ctx: RoomNetCtx,
  clientKey: string,
  direction: RoomNetDirection,
  payload: unknown
): void {
  const key = roomNetKey(clientKey, direction);
  const frame = ctx.frames === null ? payload : ctx.frames.send(key, payload);
  const link = effectiveLink(ctx, clientKey, direction);
  if (link === 'down') return;
  if (link === 'hold') ctx.kernel.hold(key);
  const client = roomClientEndpoint(clientKey);
  if (direction === 'toServer')
    ctx.kernel.send(client, ROOM_SERVER_ENDPOINT, frame, { key });
  else ctx.kernel.send(ROOM_SERVER_ENDPOINT, client, frame, { key });
}

function arrivals(ctx: RoomNetCtx, payload: unknown): readonly unknown[] {
  return ctx.frames === null ? [payload] : ctx.frames.receive(payload);
}

function oldestUndelivered(ctx: RoomNetCtx, clientKey: string): number | null {
  const waiting = DIRECTIONS.map((direction) =>
    ctx.frames?.undeliveredSince(roomNetKey(clientKey, direction))
  ).filter((sentAt) => typeof sentAt === 'number');
  return waiting.length === 0 ? null : Math.min(...waiting);
}

function isReachable(ctx: RoomNetCtx, clientKey: string): boolean {
  return (
    DIRECTIONS.every(
      (direction) => effectiveLink(ctx, clientKey, direction) === 'ok'
    ) &&
    !ctx.kernel.isPartitioned(
      roomClientEndpoint(clientKey),
      ROOM_SERVER_ENDPOINT
    )
  );
}

function buildRoomSendApi(
  ctx: RoomNetCtx
): Pick<
  HarnessRoomNetwork,
  | 'registerServer'
  | 'registerClient'
  | 'unregisterClient'
  | 'sendToServer'
  | 'sendToClient'
> {
  const { kernel } = ctx;
  return {
    registerServer(deliver) {
      kernel.register(ROOM_SERVER_ENDPOINT, async (frame) => {
        await Promise.all(
          arrivals(ctx, frame).map((payload) => {
            if (!isRoomServerIngress(payload)) {
              throw new TypeError('room server received a non-ingress payload');
            }
            return deliver(payload);
          })
        );
      });
    },
    registerClient(clientKey, deliver) {
      for (const direction of DIRECTIONS)
        ctx.frames?.open(roomNetKey(clientKey, direction));
      kernel.register(roomClientEndpoint(clientKey), async (frame) => {
        await Promise.all(arrivals(ctx, frame).map(deliver));
      });
    },
    unregisterClient(clientKey) {
      for (const direction of DIRECTIONS)
        ctx.frames?.close(roomNetKey(clientKey, direction));
      kernel.unregister(roomClientEndpoint(clientKey));
    },
    sendToServer: (clientKey, msg) => {
      transmit(ctx, clientKey, 'toServer', msg);
    },
    sendToClient: (clientKey, payload) => {
      transmit(ctx, clientKey, 'toClient', payload);
    },
  };
}

function buildRoomSilenceApi(
  ctx: RoomNetCtx
): Pick<HarnessRoomNetwork, 'lostMessages' | 'silentFor' | 'reachable'> {
  const { kernel } = ctx;
  return {
    lostMessages: (clientKey) =>
      ctx.frames === null
        ? kernel.lostSinceRegistered(roomClientEndpoint(clientKey)) > 0
        : oldestUndelivered(ctx, clientKey) !== null,
    silentFor: (clientKey, ms) => {
      const since = oldestUndelivered(ctx, clientKey);
      return since !== null && ctx.now() - since >= ms;
    },
    reachable: (clientKey) => isReachable(ctx, clientKey),
  };
}

function buildRoomLinkApi(
  ctx: RoomNetCtx
): Pick<
  HarnessRoomNetwork,
  | 'setDefaultFaults'
  | 'set'
  | 'restoreAllNetwork'
  | 'linkState'
  | 'impaired'
  | 'down'
> {
  const { kernel } = ctx;
  return {
    setDefaultFaults(faults) {
      kernel.setFaults(toKernelFaults(faults));
    },
    set(clientKey, next) {
      const prior = snapshotOf(ctx, clientKey);
      return createNetEffect(
        () => {
          applySet(ctx, clientKey, next);
        },
        () => {
          applySnapshot(ctx, clientKey, prior);
          if (prior.shared === 'ok' && prior.toServer === undefined) {
            releaseDirs(ctx, clientKey);
          }
        }
      );
    },
    restoreAllNetwork() {
      kernel.releaseAll();
      kernel.healAll();
      kernel.clearFaults();
      kernel.setFaults(ctx.healthy);
      ctx.link.clear();
      ctx.dirToServer.clear();
      ctx.dirToClient.clear();
      ctx.nodeFaults.clear();
    },
    linkState: (clientKey) => linkStateOf(ctx, clientKey),
    impaired: (clientKey) => isImpaired(ctx, clientKey),
    down: (clientKey) => isDown(ctx, clientKey),
  };
}

function buildRoomNetworkApi(args: {
  readonly scheduler: VirtualScheduler;
  readonly ctx: RoomNetCtx;
}): HarnessRoomNetwork {
  const { scheduler, ctx } = args;
  const { kernel } = ctx;
  return {
    ...buildRoomSendApi(ctx),
    ...buildRoomSilenceApi(ctx),
    ...buildRoomLinkApi(ctx),
    heldSummary() {
      return kernel
        .held()
        .map((k: string) => k.replace('\0', ':'))
        .sort();
    },
    pendingCount() {
      return scheduler.pendingTaskCount();
    },
    netPendingCount() {
      return kernel.inFlight();
    },
  };
}

export function wrapRoomNetwork(args: {
  readonly kernel: Network;
  readonly scheduler: VirtualScheduler;
  readonly faults?: RoomFaultProfile;
  readonly healthy?: NetworkFaults | undefined;
  readonly delivery?: RoomDelivery;
}): HarnessRoomNetwork {
  const healthy = args.healthy ?? RELIABLE_NETWORK;
  if (args.healthy !== undefined) args.kernel.setFaults(healthy);
  if (args.faults !== undefined) {
    args.kernel.setFaults(toKernelFaults(args.faults));
  }
  const now = (): number => args.scheduler.clock.now();
  const ctx: RoomNetCtx = {
    kernel: args.kernel,
    now,
    healthy,
    frames: args.delivery === 'socket' ? createConnectionFrames(now) : null,
    link: new Map(),
    dirToServer: new Map(),
    dirToClient: new Map(),
    nodeFaults: new Map(),
  };
  return buildRoomNetworkApi({ scheduler: args.scheduler, ctx });
}
