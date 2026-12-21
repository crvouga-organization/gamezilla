import { LOADED_GAME_PLUGINS } from '@libs/runtime-shared-ts/game-plugins-loader';
import type { CreateRoomTransport } from '@libs/spaces-client-ts/room-transport-factory';
import { composeSpaceRoomModule } from '@libs/spaces-shared-ts/load-game-plugins';
import {
  SpaceHostObserved,
  SpaceSeatJoined,
} from '@libs/spaces-shared-ts/space-members-messages';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  isMessageEnvelope,
  type Message,
} from '@pkgs/message-shared-ts/message';
import {
  type LoopbackRoomHost,
  LoopbackRoomTransport,
} from '@pkgs/room-adapter-memory-shared-ts/loopback-transport';
import { ROOM_PRESENCE_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import type { RoomAttachment } from '@pkgs/room-root-shared-ts/room-server-types';
import type { LogEntry, RoomActor } from '@pkgs/room-root-shared-ts/types';
import {
  parseClientToServerWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@pkgs/room-root-shared-ts/wire';
import type { CreateId, Random } from '@pkgs/uuid-shared-ts/create-id';
import type { ExampleSpace } from './app-seeds.example';

export type ExampleRoom = {
  readonly space: ExampleSpace;
  readonly events?: readonly Message[] | undefined;
};

type RoomPorts = {
  readonly clock: Clock;
  readonly random: Random;
  readonly createId: CreateId;
};

function syncFrames(
  log: readonly LogEntry[],
  fromSeq: number,
  clients: readonly RoomActor[]
): readonly ServerToClientWire[] {
  return [
    {
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.welcome,
      fromSeq,
      lastSeq: log.length,
      entries: log.filter((entry) => entry.seq > fromSeq),
    },
    { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.roster, clients },
  ];
}

function rosterOf(
  peers: ReadonlyMap<string, RoomAttachment>,
  others: readonly RoomActor[]
): readonly RoomActor[] {
  const connected = [...peers.values()].map(({ actor }) => actor);
  const here = new Set(connected.map(({ id }) => id));
  return [...connected, ...others.filter(({ id }) => !here.has(id))];
}

function committedFrame(
  entries: LogEntry[],
  commandId?: string
): ServerToClientWire {
  return commandId === undefined
    ? { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.committed, entries }
    : { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.committed, commandId, entries };
}

function sendTo(
  peers: Iterable<RoomAttachment>,
  frames: readonly ServerToClientWire[]
): void {
  for (const peer of peers) for (const frame of frames) peer.send(frame);
}

function phoneActors(space: ExampleSpace): readonly RoomActor[] {
  return [space.host, ...space.guests].map((member) => ({
    id: member.id,
    clientId: `${member.username}-phone`,
  }));
}

function openingEvents(room: ExampleRoom): readonly Message[] {
  const { space } = room;
  return [
    SpaceHostObserved({ memberId: space.host.id }),
    ...[space.host, ...space.guests].map(({ id }) =>
      SpaceSeatJoined({ memberId: id })
    ),
    ...(room.events ?? []),
  ];
}

type RoomModule = ReturnType<typeof composeSpaceRoomModule>;

type RoomCore = {
  readonly room: ExampleRoom;
  readonly ports: RoomPorts;
  readonly module: RoomModule;
  readonly peers: Map<string, RoomAttachment>;
  readonly others: readonly RoomActor[];
  readonly log: LogEntry[];
  state: ReturnType<RoomModule['initial']>;
};

function commit(
  core: RoomCore,
  events: readonly Message[],
  actor?: RoomActor
): LogEntry[] {
  const entries = events.map((event): LogEntry => {
    core.state = core.module.reduce(core.state, event);
    const entry = {
      seq: core.log.length + 1,
      event,
      ts: core.ports.clock.now(),
    };
    return actor === undefined ? entry : { ...entry, actor };
  });
  core.log.push(...entries);
  return entries;
}

function observePresence(core: RoomCore): void {
  const clients = rosterOf(core.peers, core.others);
  const payload = core.module.connections.presenceCommand?.(
    core.state,
    clients.map(({ id }) => id),
    clients,
    [core.room.space.host.id]
  );
  if (payload === null || payload === undefined) return;
  const result = core.module.decide(
    core.state,
    { id: core.ports.createId(), ts: core.ports.clock.now(), payload },
    ROOM_PRESENCE_IDENTITY
  );
  if (result.ok)
    sendTo(core.peers.values(), [committedFrame(commit(core, result.events))]);
}

function answer(core: RoomCore, peer: RoomAttachment, raw: unknown): void {
  const wire = parseClientToServerWire(raw);
  if (wire === null) return;
  if (wire.kind === ROOM_WIRE_KIND.ping) {
    peer.send({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.pong });
    return;
  }
  if (wire.kind === ROOM_WIRE_KIND.sync) {
    const clients = rosterOf(core.peers, core.others);
    sendTo([peer], syncFrames(core.log, wire.fromSeq, clients));
    return;
  }
  if (wire.kind !== ROOM_WIRE_KIND.command) return;
  if (!isMessageEnvelope(wire.payload)) return;
  const result = core.module.decide(
    core.state,
    {
      id: wire.id,
      ts: core.ports.clock.now(),
      payload: wire.payload,
      clientId: peer.actor.clientId,
    },
    peer.actor.id
  );
  if (!result.ok) {
    peer.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.rejected,
      commandId: wire.id,
      error: result.error,
    });
    return;
  }
  const entries = commit(core, result.events, peer.actor);
  sendTo(core.peers.values(), [committedFrame(entries, wire.id)]);
}

function openExampleRoom(
  room: ExampleRoom,
  ports: RoomPorts
): LoopbackRoomHost {
  const module = composeSpaceRoomModule(LOADED_GAME_PLUGINS.games, {
    now: ports.clock.now,
    random: ports.random,
    authority: true,
  });
  const core: RoomCore = {
    room,
    ports,
    module,
    peers: new Map(),
    others: phoneActors(room.space),
    log: [],
    state: module.initial(),
  };
  commit(core, openingEvents(room));
  return {
    attach(peer) {
      core.peers.set(peer.id, peer);
      observePresence(core);
      return {
        receive: (raw) => {
          answer(core, peer, raw);
          return Promise.resolve();
        },
        close: () => {
          if (core.peers.delete(peer.id)) observePresence(core);
        },
      };
    },
  };
}

const UNREACHABLE_ROOM: LoopbackRoomHost = {
  attach: () => ({ receive: () => Promise.resolve(), close: () => undefined }),
};

export function exampleRoomTransport(
  rooms: readonly ExampleRoom[],
  ports: RoomPorts
): CreateRoomTransport {
  const open = new Map(
    rooms.map((room) => [
      spaceRoomTopic(room.space.id),
      openExampleRoom(room, ports),
    ])
  );
  return ({ topic, identity, clientId }) =>
    new LoopbackRoomTransport({
      server: open.get(topic) ?? UNREACHABLE_ROOM,
      connectionId: ports.createId(),
      identity,
      clientId,
    });
}
