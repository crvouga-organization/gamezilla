import { present } from '@platform/assert-shared/present';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import {
  ROOM_ACTOR_CLIENT_ID_HEADER,
  ROOM_ACTOR_GRANTS_HEADER,
  ROOM_ACTOR_ID_HEADER,
  ROOM_EMPTY_HEADER,
} from '@product/app-root-server/room-route';
import { LOADED_GAME_PLUGINS } from '@product/app-shell-shared/game-plugins-loader';
import type { Table } from '@product/command-contents-harness/database';
import type { RoomServerApp } from '@product/space-server-harness/in-process-room-node';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';

export type RoomService = RoomServerApp['services'];
type Topic = NonNullable<ReturnType<RoomServerApp['exportTopic']>>;
type Place = {
  readonly topic: string;
  readonly identity: string;
  readonly clientId: string;
};
type Seat = Place & { readonly grants: readonly string[] };
type Room = Topic & {
  readonly state: Readonly<Record<string, unknown>>;
  readonly people: readonly Seat[];
};
export type RoomImage = ReadonlyMap<string, Room>;

type Taken = {
  readonly seat: Seat;
  readonly transport: ReturnType<RoomServerApp['createAdmittedTransport']>;
};
type Building = {
  readonly node: RoomServerApp;
  readonly people: Map<string, Taken>;
};

export type Rooms = {
  readonly node: () => Promise<RoomServerApp>;
  readonly image: () => RoomImage;
  readonly enter: (seat: Seat) => Promise<void>;
  readonly leave: (place: Place) => Promise<void>;
  readonly close: () => void;
};

const nameOf = ({ topic, identity, clientId }: Place): string =>
  [topic, identity, clientId].join(' ');

async function sitDown(
  { node, people }: Building,
  seat: Seat,
  wasHere: boolean
): Promise<void> {
  const transport = node.createAdmittedTransport({ ...seat, wasHere });
  people.set(nameOf(seat), { seat, transport });
  await transport.connect();
}

async function buildingLike(
  { ports }: Session,
  image: RoomImage
): Promise<Building> {
  const { clock, timers, createId, random } = ports;
  const node = createInProcessRoomNode(
    { clock, timers, createId, random, seed: 1n },
    {
      games: LOADED_GAME_PLUGINS.games,
      gateway: { roomGrants: () => Promise.resolve([]) },
    }
  );
  const building: Building = { node, people: new Map() };
  for (const [topic, { liveState, entries, dedup, people }] of image) {
    await node.replaceTopic(topic, { liveState, entries, dedup: dedup ?? {} });
    for (const seat of people) await sitDown(building, seat, true);
  }
  return building;
}

function peopleIn({ people }: Building, topic: string): readonly Seat[] {
  return [...people.values()]
    .filter(
      ({ seat, transport }) => seat.topic === topic && transport.isConnected
    )
    .map(({ seat }) => seat);
}

// A room somebody opened before anything was saved in it. A match room is one
// until its first player brings the opening position.
const NOTHING_SAVED: Topic = {
  liveState: null,
  lastSeq: 0,
  entries: [],
  dedupSize: 0,
  dedup: {},
};

function imageOf(building: Building): RoomImage {
  const { node } = building;
  return new Map(
    node.listTopics().map((topic) => [
      topic,
      {
        ...(node.exportTopic(topic) ?? NOTHING_SAVED),
        state: node.inspect(topic)?.committedState ?? {},
        people: peopleIn(building, topic),
      },
    ])
  );
}

export function openRooms(session: Session, image: RoomImage): Rooms {
  const opened: {
    pending: Promise<Building> | null;
    building: Building | null;
  } = { pending: null, building: null };
  const open = (): Promise<Building> => {
    opened.pending ??= buildingLike(session, image).then((building) => {
      opened.building = building;
      return building;
    });
    return opened.pending;
  };
  return {
    node: async () => (await open()).node,
    image: () => (opened.building === null ? image : imageOf(opened.building)),
    enter: async (seat) => {
      const building = await open();
      await sitDown(building, seat, false);
      await building.node.services.read(seat.topic);
    },
    leave: async (place) => {
      const { people, node } = await open();
      people.get(nameOf(place))?.transport.destroy();
      people.delete(nameOf(place));
      await node.services.read(place.topic);
    },
    close: () => {
      opened.building?.node.dispose();
    },
  };
}

export function roomServiceOver(current: () => Rooms): RoomService {
  const service = async (): Promise<RoomService> =>
    (await current().node()).services;
  return {
    read: async (...asked) => (await service()).read(...asked),
    hasAuthority: async (...asked) => (await service()).hasAuthority(...asked),
    setAvailability: async (...asked) =>
      (await service()).setAvailability(...asked),
    send: async (...asked) => (await service()).send(...asked),
    disconnect: async (...asked) => (await service()).disconnect(...asked),
    sendAndDisconnect: async (...asked) =>
      (await service()).sendAndDisconnect(...asked),
    eraseIdentity: async (...asked) =>
      (await service()).eraseIdentity(...asked),
  };
}

const whoIsLetIn = ({ headers }: Request, isEmpty: boolean): Response =>
  Response.json(
    {
      who: headers.get(ROOM_ACTOR_ID_HEADER),
      grants: (headers.get(ROOM_ACTOR_GRANTS_HEADER) ?? '').split(',').sort(),
    },
    isEmpty ? { headers: { [ROOM_EMPTY_HEADER]: '1' } } : {}
  );

async function whoIsSentAway(request: Request): Promise<string> {
  const order: unknown = await request.json();
  const isOrder =
    typeof order === 'object' && order !== null && 'identity' in order;
  return String(isOrder ? order.identity : '');
}

function seatFor(topic: string, { headers }: Request): Seat | null {
  const identity = headers.get(ROOM_ACTOR_ID_HEADER);
  const clientId = headers.get(ROOM_ACTOR_CLIENT_ID_HEADER);
  const grants = (headers.get(ROOM_ACTOR_GRANTS_HEADER) ?? '').split(',');
  return identity === null || clientId === null
    ? null
    : { topic, identity, clientId, grants };
}

export function roomsBehind(current: () => Rooms) {
  const { disconnect } = roomServiceOver(current);
  const topics = new WeakMap<object, string>();
  return {
    idFromName: (topic: string): object => {
      const id = {};
      topics.set(id, topic);
      return id;
    },
    get: (id: object) => ({
      fetch: async (request: Request): Promise<Response> => {
        const topic = present(topics.get(id), 'the topic of a room');
        if (!request.headers.has('upgrade')) {
          await disconnect(topic, await whoIsSentAway(request));
          return Response.json({});
        }
        const seat = seatFor(topic, request);
        if (seat !== null) await current().enter(seat);
        const { node } = current();
        const isEmpty = ((await node()).exportTopic(topic)?.lastSeq ?? 0) === 0;
        return whoIsLetIn(request, isEmpty);
      },
    }),
  };
}

export const NEWEST_ONE_IS_THE_STATE: ReadonlySet<string> = new Set([
  'chess-match/game-changed',
]);

const NOTED_ANEW_AT_EVERY_START = 'joinedAt';

const lastingPartOf = (state: unknown): string =>
  JSON.stringify(state, (key, value) =>
    key === NOTED_ANEW_AT_EVERY_START ? undefined : value
  );

function partsOf({
  state,
  entries,
}: Room): readonly (readonly [string, unknown])[] {
  const events = Map.groupBy(
    entries.filter(({ event }) => !NEWEST_ONE_IS_THE_STATE.has(event.type)),
    ({ event }) => event.type
  );
  return [
    ...Object.entries(state).map(
      ([key, value]) => [key, lastingPartOf(value)] as const
    ),
    ...[...events].map(
      ([type, sent]) =>
        [
          type,
          sent.map(({ actor, event, ts }) => [actor, event.payload, ts]),
        ] as const
    ),
  ];
}

export function tableOfRooms(rooms: RoomImage): Table {
  return new Map(
    [...rooms]
      .filter(([, { entries }]) => entries.length > 0)
      .flatMap(([topic, room]) =>
        partsOf(room).map(([part, value]) => ({
          id: `${topic} ${part}`,
          value,
        }))
      )
      .map((row) => [row.id, row])
  );
}
