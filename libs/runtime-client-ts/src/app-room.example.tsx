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
import type { ExampleSpace } from './app-people.example';

/** A space whose room is running, and what the host already did in it. */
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

function openExampleRoom(
  room: ExampleRoom,
  ports: RoomPorts
): LoopbackRoomHost {
  const { space } = room;
  const module = composeSpaceRoomModule(LOADED_GAME_PLUGINS.games, {
    now: ports.clock.now,
    random: ports.random,
    authority: true,
  });
  const peers = new Map<string, RoomAttachment>();
  const others = phoneActors(space);
  const log: LogEntry[] = [];
  let state = module.initial();

  const commit = (events: readonly Message[], actor?: RoomActor) => {
    const entries = events.map((event): LogEntry => {
      state = module.reduce(state, event);
      const entry = { seq: log.length + 1, event, ts: ports.clock.now() };
      return actor === undefined ? entry : { ...entry, actor };
    });
    log.push(...entries);
    return entries;
  };
  const broadcast = (frame: ServerToClientWire): void =>
    sendTo(peers.values(), [frame]);
  const roster = (): readonly RoomActor[] => rosterOf(peers, others);
  const observePresence = (): void => {
    const clients = roster();
    const payload = module.connections.presenceCommand?.(
      state,
      clients.map(({ id }) => id),
      clients,
      [space.host.id]
    );
    if (payload === null || payload === undefined) return;
    const result = module.decide(
      state,
      { id: ports.createId(), ts: ports.clock.now(), payload },
      ROOM_PRESENCE_IDENTITY
    );
    if (result.ok) broadcast(committedFrame(commit(result.events)));
  };
  const answer = (peer: RoomAttachment, raw: unknown): void => {
    const wire = parseClientToServerWire(raw);
    if (wire === null) return;
    if (wire.kind === ROOM_WIRE_KIND.ping)
      return peer.send({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.pong });
    if (wire.kind === ROOM_WIRE_KIND.sync)
      return sendTo([peer], syncFrames(log, wire.fromSeq, roster()));
    if (wire.kind !== ROOM_WIRE_KIND.command) return;
    if (!isMessageEnvelope(wire.payload)) return;
    const result = module.decide(
      state,
      {
        id: wire.id,
        ts: ports.clock.now(),
        payload: wire.payload,
        clientId: peer.actor.clientId,
      },
      peer.actor.id
    );
    if (result.ok)
      return broadcast(
        committedFrame(commit(result.events, peer.actor), wire.id)
      );
    peer.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.rejected,
      commandId: wire.id,
      error: result.error,
    });
  };

  commit(openingEvents(room));
  return {
    attach(peer) {
      peers.set(peer.id, peer);
      observePresence();
      return {
        receive: (raw) => {
          answer(peer, raw);
          return Promise.resolve();
        },
        close: () => {
          if (peers.delete(peer.id)) observePresence();
        },
      };
    },
  };
}

const UNREACHABLE_ROOM: LoopbackRoomHost = {
  attach: () => ({ receive: () => Promise.resolve(), close: () => undefined }),
};

/** The live rooms of a story; any other room never answers. */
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
