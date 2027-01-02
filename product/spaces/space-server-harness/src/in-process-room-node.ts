import type { Message } from '@platform/message-shared/message';
import {
  type LoopbackRoomHost,
  LoopbackRoomTransport,
} from '@platform/room-adapter-memory-shared/loopback-transport';
import type {
  RoomStorageTopicReplace,
  RoomStorageTopicSnapshot,
} from '@platform/room-adapter-memory-shared/room-storage';
import { ROOM_SCHEDULER_IDENTITY } from '@platform/room-shared/builtin';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { ClientTransport } from '@platform/room-shared/transport';
import type { RoomActor, RoomState } from '@platform/room-shared/types';
import type { CreateRoomTransport } from '@product/app-env-client/client-env';
import type {
  RoomGrantsCtx,
  RoomSeedTarget,
} from '@product/app-module-shared/server';
import type { EnvTime } from '@product/app-module-shared/sync';
import {
  leftWhileConnecting,
  matchRoomAdmits,
  spaceRoomAdmits,
} from '@product/permissions-shared/space-roles';
import type { GameDefinition } from '@product/spaces-shared/game';
import { composeRoomModules } from '@product/spaces-shared/load-game-plugins';
import { createTopicRegistry, type TopicEntry } from './room-topics';

type TransportArgs = Parameters<CreateRoomTransport>[0];

type Member = RoomGrantsCtx['actor'];

type RoomGateway = {
  readonly roomGrants: (args: {
    readonly topic: string;
    readonly actor: Member;
  }) => Promise<readonly string[]>;
  readonly resolveActor?: (args: {
    readonly token: string | null;
    readonly deviceId: string;
  }) => Promise<Member & { readonly sessionUnrecognised: boolean }>;
  readonly roomAdmitted?: (args: {
    readonly topic: string;
    readonly actor: Member;
    readonly grants: readonly string[];
  }) => Promise<void>;
  readonly roomSeedGrant?: (args: {
    readonly topic: string;
    readonly actor: Member;
  }) => Promise<string | null>;
  readonly applyRoomSeedGrant?: (args: {
    readonly topic: string;
    readonly actor: Member;
    readonly grant: string;
    readonly server: RoomSeedTarget;
  }) => Promise<boolean>;
};

type RoomTopicView = {
  readonly topic: string;
  readonly committedState: RoomState;
  readonly roster: readonly RoomActor[];
  readonly storage: RoomStorageTopicSnapshot | null;
};

type AdmittedArgs = Pick<TransportArgs, 'topic' | 'identity' | 'clientId'> & {
  readonly grants: readonly string[];
  readonly wasHere?: boolean;
};

type RoomTransports = {
  readonly createTransport: CreateRoomTransport;
  readonly createAdmittedTransport: (args: AdmittedArgs) => ClientTransport;
};

export type RoomServerApp = RoomTransports & {
  readonly env: EnvTime;
  readonly services: RoomServicePort;
  readonly dispatchScheduled: (
    topic: string,
    payload: Message
  ) => Promise<void>;
  listTopics(): readonly string[];
  inspect(topic: string): RoomTopicView | null;
  subscribe(listener: () => void): () => void;
  exportTopic(topic: string): RoomStorageTopicSnapshot | null;
  replaceTopic(topic: string, next: RoomStorageTopicReplace): Promise<void>;
  dropTopic(topic: string): void;
  dispose(): void;
};

type ChangeListeners = {
  readonly subscribe: (listener: () => void) => () => void;
  readonly notify: () => void;
  readonly clear: () => void;
};

type Admission = {
  readonly grants: readonly string[];
  readonly wasHere?: boolean;
  readonly afterOpening: () => Promise<void>;
};

type RoomNodeState = {
  readonly env: EnvTime;
  readonly gateway: RoomGateway;
  readonly topics: Map<string, TopicEntry>;
  readonly getOrCreate: (topic: string) => TopicEntry;
  readonly listeners: ChangeListeners;
  disposed: boolean;
};

function withReadyGate(
  inner: ClientTransport,
  ready: (cancelled: () => boolean) => Promise<void>,
  afterOpening: () => Promise<void>
): ClientTransport {
  let destroyed = false;
  return {
    get isConnected() {
      return inner.isConnected;
    },
    async connect() {
      try {
        await ready(() => destroyed);
      } catch (cause) {
        if (!destroyed) throw cause;
      }
      if (destroyed) return;
      await inner.connect();
      await afterOpening();
    },
    sendJson(payload) {
      inner.sendJson(payload);
    },
    subscribe(handler) {
      return inner.subscribe(handler);
    },
    onHandlers(h) {
      return inner.onHandlers(h);
    },
    destroy() {
      destroyed = true;
      inner.destroy();
    },
  };
}

function createChangeListeners(): ChangeListeners {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify() {
      const failures: unknown[] = [];
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (cause) {
          failures.push(cause);
        }
      }
      if (failures.length > 0)
        throw new AggregateError(
          failures,
          'a room change listener failed; the remaining listeners were still notified'
        );
    },
    clear() {
      listeners.clear();
    },
  };
}

function closeStaleConnections(
  entry: TopicEntry,
  actor: { readonly id: string; readonly clientId: string }
): void {
  for (const stale of entry.server.connectionIdsForActor(
    actor.id,
    actor.clientId
  )) {
    entry.connections.get(stale)?.close();
    entry.server.detach(stale);
  }
}

function loopbackHostFor(
  entry: TopicEntry,
  admission: () => Pick<Admission, 'grants' | 'wasHere'>,
  closeTransport: () => void
): LoopbackRoomHost {
  return {
    attach({ id, actor, send }) {
      closeStaleConnections(entry, actor);
      const { grants, wasHere = false } = admission();
      const peer = entry.server.attach({
        id,
        actor,
        send,
        grants,
        silent: wasHere,
      });
      entry.connections.set(id, { identity: actor.id, close: closeTransport });
      return {
        receive: peer.receive,
        close: () => {
          entry.connections.delete(id);
          peer.close();
        },
      };
    },
  };
}

function actorOf(args: TransportArgs) {
  return {
    memberId: args.identity,
    deviceId: args.installId,
    accountId: args.identity === args.installId ? null : args.identity,
  };
}

function admissionDenied(
  args: TransportArgs,
  grants: readonly string[]
): boolean {
  return args.module === 'space'
    ? !spaceRoomAdmits(grants)
    : !matchRoomAdmits(grants);
}

function refusalReason(
  args: TransportArgs,
  sessionUnrecognised: boolean
): string {
  if (sessionUnrecognised) return 'session not recognised';
  return args.module === 'space' ? 'not in the space' : 'not in a match space';
}

function admitWith(grants: readonly string[]): Admission {
  return { grants, afterOpening: () => Promise.resolve() };
}

function buildLoopbackTransport(
  env: EnvTime,
  entry: TopicEntry,
  args: Pick<TransportArgs, 'identity' | 'clientId'>,
  admit: (cancelled: () => boolean) => Promise<Admission>
): ClientTransport {
  const connectionId = env.createId();
  let admission = admitWith([]);
  const transport: LoopbackRoomTransport = new LoopbackRoomTransport({
    server: loopbackHostFor(
      entry,
      () => admission,
      () => transport.closeFromServer()
    ),
    connectionId,
    identity: args.identity,
    clientId: args.clientId,
  });
  return withReadyGate(
    transport,
    async (cancelled) => {
      await entry.ready;
      if (cancelled()) return;
      admission = await admit(cancelled);
    },
    () => admission.afterOpening()
  );
}

async function admitMatchTransport(
  state: RoomNodeState,
  entry: TopicEntry,
  args: {
    readonly topic: string;
    readonly actor: Member;
    readonly grants: readonly string[];
  },
  cancelled: () => boolean
): Promise<Admission> {
  const { roomSeedGrant, applyRoomSeedGrant, roomAdmitted } = state.gateway;
  if (roomSeedGrant !== undefined && applyRoomSeedGrant !== undefined) {
    const grant = await roomSeedGrant({ topic: args.topic, actor: args.actor });
    if (cancelled()) return admitWith([]);
    if (grant !== null) {
      const ok = await applyRoomSeedGrant({
        ...args,
        grant,
        server: entry.server,
      });
      if (!ok) throw new Error('invalid match grant');
    }
  }
  if (entry.server.lastSeq !== 0 || roomAdmitted === undefined)
    return admitWith(args.grants);
  return {
    grants: args.grants,
    afterOpening: async () => {
      if (!state.disposed) await roomAdmitted(args);
    },
  };
}

async function admitLoopbackTransport(
  state: RoomNodeState,
  entry: TopicEntry,
  args: TransportArgs,
  cancelled: () => boolean
): Promise<Admission> {
  const { gateway } = state;
  const token = await args.getSessionToken();
  if (cancelled()) return admitWith([]);
  const resolved =
    gateway.resolveActor === undefined
      ? { ...actorOf(args), sessionUnrecognised: false }
      : await gateway.resolveActor({
          token: token ?? null,
          deviceId: args.installId,
        });
  if (cancelled()) return admitWith([]);
  const readGrants = async () =>
    gateway.roomGrants({ topic: args.topic, actor: resolved });
  const grants = await readGrants();
  if (admissionDenied(args, grants)) {
    throw new Error(refusalReason(args, resolved.sessionUnrecognised));
  }
  if (resolved.memberId !== args.identity) {
    throw new Error('session identity mismatch');
  }
  if (args.module !== 'space') {
    return admitMatchTransport(
      state,
      entry,
      { topic: args.topic, actor: resolved, grants },
      cancelled
    );
  }
  return {
    grants,
    afterOpening: async () => {
      const left = await leftWhileConnecting(grants, () =>
        readGrants().catch(() => null)
      );
      if (left && !state.disposed)
        await createRoomServices(state).disconnect(args.topic, args.identity);
      else if (!state.disposed)
        await gateway.roomAdmitted?.({
          topic: args.topic,
          actor: resolved,
          grants,
        });
    },
  };
}

function createRoomServices(state: RoomNodeState): RoomServerApp['services'] {
  const { getOrCreate } = state;
  const services: RoomServerApp['services'] = {
    async sendAndDisconnect(topic, commandId, payload, ...[identity, options]) {
      const receipt = await services.send(topic, commandId, payload, options);
      await services.disconnect(topic, identity);
      return receipt;
    },
    async setAvailability(topic, available) {
      const entry = getOrCreate(topic);
      await entry.ready;
      await entry.server.setAvailability(available);
    },
    async read(topic) {
      const entry = getOrCreate(topic);
      await entry.ready;
      return entry.server.readState();
    },
    async hasAuthority(topic) {
      const entry = state.topics.get(topic);
      return entry !== undefined && entry.server.hasAuthority();
    },
    async send(topic, commandId, payload, options) {
      const entry = getOrCreate(topic);
      await entry.ready;
      return entry.server.injectServiceCommand({
        id: commandId,
        identity: ROOM_SERVICE_IDENTITY,
        payload,
        ...options,
      });
    },
    async eraseIdentity(topic, identity, replacement) {
      const entry = getOrCreate(topic);
      await entry.ready;
      await entry.server.eraseIdentity({ identity, replacement });
    },
    async disconnect(topic, identity) {
      const entry = getOrCreate(topic);
      await entry.ready;
      entry.server.disconnectActor(identity);
      for (const connection of [...entry.connections.values()]) {
        if (identity === null || connection.identity === identity)
          connection.close();
      }
    },
  };
  return services;
}

function inspectRoomTopic(state: RoomNodeState, topic: string) {
  const entry = state.topics.get(topic);
  if (entry === undefined) return null;
  return {
    topic,
    committedState: entry.server.getCommittedState(),
    roster: entry.server.getRoster(),
    storage: entry.storage.snapshotTopic(topic),
  };
}

async function replaceRoomTopic(
  state: RoomNodeState,
  topic: string,
  next: Parameters<RoomServerApp['replaceTopic']>[1]
): Promise<void> {
  if (state.disposed) throw new Error('RoomServerApp: disposed');
  const entry = state.getOrCreate(topic);
  await entry.ready;
  entry.storage.replaceTopic(topic, next);
  await entry.server.reload();
  state.listeners.notify();
}

function dropRoomTopic(state: RoomNodeState, topic: string): void {
  const entry = state.topics.get(topic);
  if (entry === undefined) return;
  entry.disposeSchedule();
  state.topics.delete(topic);
  state.listeners.notify();
}

function disposeRoomNode(state: RoomNodeState): void {
  if (state.disposed) return;
  state.disposed = true;
  for (const entry of state.topics.values()) entry.disposeSchedule();
  state.topics.clear();
  state.listeners.clear();
}

function roomTransports(state: RoomNodeState): RoomTransports {
  const { env, getOrCreate } = state;
  return {
    createTransport: (args) => {
      if (state.disposed) throw new Error('RoomServerApp: disposed');
      const entry = getOrCreate(args.topic);
      return buildLoopbackTransport(env, entry, args, (cancelled) =>
        admitLoopbackTransport(state, entry, args, cancelled)
      );
    },
    createAdmittedTransport: (args) => {
      if (state.disposed) throw new Error('RoomServerApp: disposed');
      const { topic, grants, wasHere = false } = args;
      return buildLoopbackTransport(env, getOrCreate(topic), args, () =>
        Promise.resolve({ ...admitWith(grants), wasHere })
      );
    },
  };
}

export function createInProcessRoomNode(
  env: EnvTime,
  deps: {
    readonly games: readonly GameDefinition[];
    readonly gateway: RoomGateway;
  }
): RoomServerApp {
  const { games, gateway } = deps;
  const modules = composeRoomModules(games, () => env.clock.now(), env.random);
  const listeners = createChangeListeners();
  const registry = createTopicRegistry({
    env,
    games,
    modules,
    onCreated: listeners.notify,
  });
  const state: RoomNodeState = {
    env,
    gateway,
    topics: registry.topics,
    getOrCreate: registry.getOrCreate,
    listeners,
    disposed: false,
  };
  return {
    env,
    async dispatchScheduled(topic, payload) {
      const entry = state.getOrCreate(topic);
      await entry.ready;
      await entry.server.injectCommand({
        id: env.createId(),
        identity: ROOM_SCHEDULER_IDENTITY,
        payload,
      });
    },
    services: createRoomServices(state),
    ...roomTransports(state),
    listTopics: () => [...state.topics.keys()],
    inspect: (topic) => inspectRoomTopic(state, topic),
    exportTopic(topic) {
      const entry = state.topics.get(topic);
      if (entry === undefined) return null;
      return entry.storage.exportTopic(topic);
    },
    replaceTopic: (topic, next) => replaceRoomTopic(state, topic, next),
    dropTopic: (topic) => dropRoomTopic(state, topic),
    subscribe: (listener) => state.listeners.subscribe(listener),
    dispose: () => disposeRoomNode(state),
  };
}
