import {
  canSubscribeToTopic,
  defaultEntryChannel,
} from '@product/app-module-shared/sync';
import type { createServer } from '@product/app-root-server/create-server';
import type { APP } from '@product/app-shell-shared/app-subs';
import { localSchema } from '@product/app-shell-shared/local-schema';
import type { Table } from '@product/command-contents-harness/database';
import type { AppOnThePhone } from '@product/command-contents-harness/phones';
import { mutationEnvFor } from '@product/permissions-shared/world';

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

export const onThePhone = (app: typeof APP): AppOnThePhone => ({
  queries: app.queries,
  topicMap: app.topicMap,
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
});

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
