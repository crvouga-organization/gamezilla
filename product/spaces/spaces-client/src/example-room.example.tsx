import type { Clock } from '@platform/clock-shared/types';
import {
  isMessageEnvelope,
  type Message,
} from '@platform/message-shared/message';
import {
  type LoopbackRoomHost,
  LoopbackRoomTransport,
} from '@platform/room-adapter-memory-shared/loopback-transport';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import type { RoomAttachment } from '@platform/room-shared/room-server-types';
import type { LogEntry, RoomActor } from '@platform/room-shared/types';
import {
  type ClientToServerWire,
  parseClientToServerWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import { GameScreenShown, GameSelected } from '@product/spaces-shared/games';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import {
  SpaceHostObserved,
  SpaceSeatJoined,
} from '@product/spaces-shared/space-members-messages';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { AVERY } from './example-people.example';
import type { ExampleSpace } from './example-spaces.example';
import type { CreateRoomTransport } from './room-transport-factory';

type RoomPorts = {
  readonly clock: Clock;
  readonly random: Random;
  readonly createId: CreateId;
};

function createRoomLog(ports: RoomPorts) {
  const module = composeSpaceRoomModule([], {
    now: ports.clock.now,
    random: ports.random,
    authority: true,
  });
  const entries: LogEntry[] = [];
  let state = module.initial();
  return {
    after: (seq: number) => entries.filter((entry) => entry.seq > seq),
    lastSeq: () => entries.length,
    commit(events: readonly Message[], actor?: RoomActor): LogEntry[] {
      const added = events.map((event): LogEntry => {
        state = module.reduce(state, event);
        const entry = {
          seq: entries.length + 1,
          event,
          ts: ports.clock.now(),
        };
        entries.push(actor === undefined ? entry : { ...entry, actor });
        return entry;
      });
      return added;
    },
    decide: (payload: Message, id: string, actor: RoomActor) =>
      module.decide(
        state,
        { id, ts: ports.clock.now(), payload, clientId: actor.clientId },
        actor.id
      ),
    presence: (roster: readonly RoomActor[], hostId: string) =>
      module.connections.presenceCommand?.(
        state,
        roster.map(({ id }) => id),
        roster,
        [hostId]
      ) ?? null,
  };
}

type RoomLog = ReturnType<typeof createRoomLog>;

function createRoomPeers(space: ExampleSpace) {
  const peers = new Map<string, RoomAttachment>();
  const others = [space.host, ...space.guests]
    .filter((member) => member.id !== AVERY.id)
    .map((member) => ({
      id: member.id,
      clientId: `${member.username}-phone`,
    }));
  const elsewhere =
    space.controlledFrom === undefined
      ? []
      : [{ id: AVERY.id, clientId: space.controlledFrom }];
  return {
    peers,
    broadcast(frame: ServerToClientWire): void {
      for (const peer of peers.values()) peer.send(frame);
    },
    roster(): readonly RoomActor[] {
      const connected = [...peers.values()].map(({ actor }) => actor);
      const here = new Set(connected.map(({ id }) => id));
      return [
        ...elsewhere,
        ...connected,
        ...others.filter(({ id }) => !here.has(id)),
      ];
    },
  };
}

type RoomPeers = ReturnType<typeof createRoomPeers>;

function welcome(
  peer: RoomAttachment,
  fromSeq: number,
  log: RoomLog,
  room: RoomPeers
): void {
  peer.send({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.welcome,
    fromSeq,
    lastSeq: log.lastSeq(),
    entries: log.after(fromSeq),
  });
  peer.send({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.roster,
    clients: room.roster(),
  });
}

function runCommand(
  peer: RoomAttachment,
  command: Extract<ClientToServerWire, { kind: 'command' }>,
  log: RoomLog,
  room: RoomPeers
): void {
  if (!isMessageEnvelope(command.payload)) return;
  const result = log.decide(command.payload, command.id, peer.actor);
  if (!result.ok) {
    peer.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.rejected,
      commandId: command.id,
      error: result.error,
    });
    return;
  }
  room.broadcast({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.committed,
    commandId: command.id,
    entries: log.commit(result.events, peer.actor),
  });
}

function answer(
  peer: RoomAttachment,
  raw: unknown,
  log: RoomLog,
  room: RoomPeers
): void {
  const wire = parseClientToServerWire(raw);
  if (wire?.kind === ROOM_WIRE_KIND.ping)
    peer.send({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.pong });
  if (wire?.kind === ROOM_WIRE_KIND.sync)
    welcome(peer, wire.fromSeq, log, room);
  if (wire?.kind === ROOM_WIRE_KIND.command) runCommand(peer, wire, log, room);
}

function openExampleRoom(
  space: ExampleSpace,
  ports: RoomPorts
): LoopbackRoomHost {
  const log = createRoomLog(ports);
  const room = createRoomPeers(space);
  log.commit([
    SpaceHostObserved({ memberId: space.host.id }),
    ...[space.host, ...space.guests].map(({ id }) =>
      SpaceSeatJoined({ memberId: id })
    ),
    ...(space.playing === undefined
      ? []
      : [GameSelected({ game: space.playing })]),
    ...(space.screen === undefined
      ? []
      : [GameScreenShown({ screen: space.screen })]),
  ]);
  const observePresence = (): void => {
    const payload = log.presence(room.roster(), space.host.id);
    if (payload === null) return;
    const result = log.decide(payload, ports.createId(), {
      id: ROOM_PRESENCE_IDENTITY,
      clientId: ROOM_PRESENCE_IDENTITY,
    });
    if (!result.ok) throw new Error('example room refused its own presence');
    room.broadcast({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      entries: log.commit(result.events),
    });
  };
  if (space.controlledFrom !== undefined) observePresence();
  return {
    attach(peer) {
      room.peers.set(peer.id, peer);
      observePresence();
      return {
        receive: (raw) => {
          answer(peer, raw, log, room);
          return Promise.resolve();
        },
        close: () => {
          if (room.peers.delete(peer.id)) observePresence();
        },
      };
    },
  };
}

const SILENT_ROOM: LoopbackRoomHost = {
  attach: () => ({ receive: () => Promise.resolve(), close: () => undefined }),
};

export function exampleRoomTransport(
  running: readonly ExampleSpace[],
  ports: RoomPorts
): CreateRoomTransport {
  const open = new Map(
    running.map((space) => [
      spaceRoomTopic(space.id),
      openExampleRoom(space, ports),
    ])
  );
  return ({ topic, identity, clientId }) =>
    new LoopbackRoomTransport({
      server: open.get(topic) ?? SILENT_ROOM,
      connectionId: ports.createId(),
      identity,
      clientId,
    });
}
