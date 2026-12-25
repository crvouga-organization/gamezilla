import type { createServer } from '@libs/app-root-server-ts/create-server';
import { LOADED_GAME_PLUGINS } from '@libs/runtime-shared-ts/game-plugins-loader';
import type { RoomServerApp } from '@libs/spaces-harness-ts/in-process-room-node';
import { createInProcessRoomNode } from '@libs/spaces-harness-ts/in-process-room-node';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';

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
export type Room = Topic & {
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

export type Payments = NonNullable<ServerEnv['billing']>;
type Provider = Payments['checkout'];
type Membership = NonNullable<
  Awaited<ReturnType<Provider['readLiveSubscription']>>
>;

export const PROVIDER = 'stripe';
const PRICE = 'subscription_monthly';
export const LEAVING_CUSTOMER = 'customer-who-is-leaving';
const LEAVING_MEMBERSHIP = 'membership-that-is-ending';
const CHECKOUT_PAGE = 'https://pay.example.test/checkout';
const PORTAL_PAGE = 'https://pay.example.test/portal';

function membershipThatEnds(periodEndMs: number): Membership {
  return {
    provider: PROVIDER,
    customerId: LEAVING_CUSTOMER,
    subscriptionId: LEAVING_MEMBERSHIP,
    offerPriceKey: PRICE,
    membership: { periodEndMs, endsAtPeriodEnd: true, status: 'active' },
  };
}

export function paymentsWithOneMembership(periodEndMs: number): Payments {
  const ending = membershipThatEnds(periodEndMs);
  const { customerId, subscriptionId, membership } = ending;
  const provider: Provider = {
    provider: PROVIDER,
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
            subscription: membership,
          },
        ],
        cursor: null,
      }),
    readPaidCheckout: () => Promise.resolve(null),
  };
  return { checkout: provider, byId: new Map([[PROVIDER, provider]]) };
}
