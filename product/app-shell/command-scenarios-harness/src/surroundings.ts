import { present } from '@platform/assert-shared/present';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import {
  canSubscribeToTopic,
  defaultEntryChannel,
} from '@product/app-module-shared/sync';
import type { createServer } from '@product/app-root-server/create-server';
import { APP } from '@product/app-shell-shared/app-subs';
import { LOADED_GAME_PLUGINS } from '@product/app-shell-shared/game-plugins-loader';
import { localSchema } from '@product/app-shell-shared/local-schema';
import type { Table } from '@product/command-contents-harness/database';
import type { AppOnThePhone } from '@product/command-contents-harness/phones';
import { mutationEnvFor } from '@product/permissions-shared/world';
import type { RoomServerApp } from '@product/spaces-harness/in-process-room-node';
import { createInProcessRoomNode } from '@product/spaces-harness/in-process-room-node';

const OF_A_GAME = { gameId: 'sokoban' };
const FROM_THE_START = {
  beforeAt: '9999-12-31T23:59:59.999Z',
  beforeId: '',
};

const ALSO_ASKED: AppOnThePhone['alsoAsked'] = {
  puzzleContentAttemptsOwned: {
    ...OF_A_GAME,
    ...FROM_THE_START,
    beforeOrder: Number.MAX_SAFE_INTEGER,
    unfinishedOnly: false,
  },
  puzzleContentOwned: { ...OF_A_GAME, afterId: '' },
  puzzleContentPackProgress: OF_A_GAME,
  puzzleContentPlatformPacks: OF_A_GAME,
  puzzleContentPublished: { ...OF_A_GAME, ...FROM_THE_START },
};

const isDeleted = ({ deleted_at }: Readonly<Record<string, unknown>>) =>
  deleted_at !== null;

const HEARD_ANOTHER_WAY: AppOnThePhone['heardAnotherWay'] = [
  {
    list: 'chessMultiplayerSession',
    table: 'profile',
    reason:
      'the new name of an earlier opponent is read when they meet or are looked up',
    isIt: (row) => !isDeleted(row),
  },
  {
    list: 'openSpaceSessions',
    table: 'spaces_open_sessions',
    reason:
      'a device closes its own session as soon as it hears that the space stopped',
    isIt: isDeleted,
  },
];

export const THIS_APP: AppOnThePhone = {
  queries: APP.queries,
  topicMap: APP.topicMap,
  ownChannel: defaultEntryChannel,
  mayHear: canSubscribeToTopic,
  alsoAsked: ALSO_ASKED,
  heardAnotherWay: HEARD_ANOTHER_WAY,
  schema: localSchema,
  envOf: ({ id, member, hasAccount }, nowMs) => ({
    ...mutationEnvFor(
      hasAccount ? 'account without a subscription' : 'guest',
      nowMs
    ),
    actorId: member,
    accountId: hasAccount ? member : null,
    deviceId: id,
    createId: () => id,
  }),
};

type ServerEnv = Parameters<typeof createServer>[0];
export type FileStore = NonNullable<ServerEnv['blob']>;
export type Files = Map<
  string,
  { readonly bytes: Uint8Array; readonly contentType: string }
>;

function bodyOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(bytes.slice());
      controller.close();
    },
  });
}

type Shelf = {
  readonly current: () => Files;
  readonly before: string;
};

function shelfOf({ current, before }: Shelf): Omit<FileStore, 'withPrefix'> {
  return {
    get: (key) => {
      const file = current().get(before + key);
      if (file === undefined) return Promise.resolve(null);
      const { bytes, contentType } = file;
      return Promise.resolve({
        body: bodyOf(bytes),
        contentType,
        size: bytes.byteLength,
      });
    },
    put: (key, bytes, contentType) => {
      current().set(before + key, { bytes: bytes.slice(), contentType });
      return Promise.resolve();
    },
    head: (key) => Promise.resolve(current().has(before + key)),
    delete: (key) => {
      current().delete(before + key);
      return Promise.resolve();
    },
    deleteMany: (keys) => {
      for (const key of keys) current().delete(before + key);
      return Promise.resolve();
    },
    getUri: () => Promise.resolve(null),
    listKeys: (prefix = '') =>
      Promise.resolve(
        [...current().keys()]
          .filter((key) => key.startsWith(before + prefix))
          .map((key) => key.slice(before.length))
          .sort()
      ),
  };
}

export function fileStoreOver(current: () => Files): FileStore {
  return {
    ...shelfOf({ current, before: '' }),
    withPrefix: (before) => ({
      ...shelfOf({ current, before }),
      withPrefix: () => {
        throw new Error('no part of the product nests its folders');
      },
    }),
  };
}

export function textsOf(files: Files): readonly string[] {
  return [...files].map(
    ([key, { bytes }]) => `${key}\n${new TextDecoder().decode(bytes)}`
  );
}

export type RoomService = RoomServerApp['services'];
type Topic = NonNullable<ReturnType<RoomServerApp['exportTopic']>>;
type Room = Topic & {
  readonly state: Readonly<Record<string, unknown>>;
};
export type RoomImage = ReadonlyMap<string, Room>;

export type Rooms = {
  readonly node: () => Promise<RoomServerApp>;
  readonly image: () => RoomImage;
  readonly close: () => void;
};

async function nodeWith(
  { ports }: Session,
  image: RoomImage
): Promise<RoomServerApp> {
  const { clock, timers, createId, random } = ports;
  const node = createInProcessRoomNode(
    { clock, timers, createId, random, seed: 1n },
    {
      games: LOADED_GAME_PLUGINS.games,
      gateway: { roomGrants: () => Promise.resolve([]) },
    }
  );
  for (const [topic, { liveState, entries, dedup }] of image)
    await node.replaceTopic(topic, { liveState, entries, dedup: dedup ?? {} });
  return node;
}

function imageOf(node: RoomServerApp): RoomImage {
  return new Map(
    node.listTopics().map((topic) => [
      topic,
      {
        ...present(node.exportTopic(topic), `the room ${topic}`),
        state: node.inspect(topic)?.committedState ?? {},
      },
    ])
  );
}

export function openRooms(session: Session, image: RoomImage): Rooms {
  const opened: {
    pending: Promise<RoomServerApp> | null;
    node: RoomServerApp | null;
  } = { pending: null, node: null };
  return {
    node: () => {
      opened.pending ??= nodeWith(session, image).then((node) => {
        opened.node = node;
        return node;
      });
      return opened.pending;
    },
    image: () => (opened.node === null ? image : imageOf(opened.node)),
    close: () => {
      opened.node?.dispose();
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

export function tableOfFiles(files: Files): Table {
  return new Map(
    [...files].map(([id, { bytes, contentType }]) => [
      id,
      { id, contentType, text: new TextDecoder().decode(bytes) },
    ])
  );
}

export type Payments = NonNullable<ServerEnv['billing']>;
type Provider = Payments['checkout'];
type Subscription = NonNullable<
  Awaited<ReturnType<Provider['readLiveSubscription']>>
>;

export const LEAVING_MEMBER = {
  provider: 'stripe',
  customerId: 'customer-who-is-leaving',
};
const PRICE = 'subscription_monthly';
const LEAVING_SUBSCRIPTION = 'subscription-that-is-ending';
const CHECKOUT_PAGE = 'https://pay.example.test/checkout';
const PORTAL_PAGE = 'https://pay.example.test/portal';

function subscriptionThatEnds(periodEndMs: number): Subscription {
  return {
    ...LEAVING_MEMBER,
    subscriptionId: LEAVING_SUBSCRIPTION,
    offerPriceKey: PRICE,
    subscription: { periodEndMs, endsAtPeriodEnd: true, status: 'active' },
  };
}

export function paymentsWithOneSubscription(periodEndMs: number): Payments {
  const ending = subscriptionThatEnds(periodEndMs);
  const { customerId, subscriptionId, subscription } = ending;
  const provider: Provider = {
    provider: LEAVING_MEMBER.provider,
    cancelSubscription: () => Promise.resolve(),
    readPayments: () => Promise.resolve([]),
    refundPayment: () => Promise.resolve(),
    startCheckout: (asked) =>
      Promise.resolve({
        kind: 'checkout',
        customerId: asked.customerId ?? `customer-${asked.accountId}`,
        url: CHECKOUT_PAGE,
      }),
    closeCheckouts: () => Promise.resolve(null),
    readLiveSubscription: (customer) =>
      Promise.resolve(customer === customerId ? ending : null),
    openPortal: () => Promise.resolve({ url: PORTAL_PAGE }),
    readCallback: () => Promise.resolve({ kind: 'unverified' }),
    readSubscription: (subscription) =>
      Promise.resolve(subscription === subscriptionId ? ending : null),
    listSubscriptions: () =>
      Promise.resolve({
        subscriptions: [
          {
            subscriptionId,
            customerId,
            accountId: null,
            subscription: subscription,
          },
        ],
        cursor: null,
      }),
    readPaidCheckout: () => Promise.resolve(null),
  };
  return {
    checkout: provider,
    byId: new Map([[LEAVING_MEMBER.provider, provider]]),
  };
}
