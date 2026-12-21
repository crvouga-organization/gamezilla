import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type {
  PubSub,
  PubSubStatus,
} from '@pkgs/pubsub-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { attachPush } from '@pkgs/sync-engine-client-ts/attach-push';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import type { MergeApplierDeps } from '@pkgs/sync-engine-client-ts/merge';
import { SubscriptionRuntime } from '@pkgs/sync-engine-client-ts/subscription-runtime';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import type {
  QueryDef,
  QueryRegistry,
} from '@pkgs/sync-engine-shared-ts/queries-types';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

function socketPubSub() {
  const listeners = new Set<(status: PubSubStatus) => void>();
  let status: PubSubStatus = 'connecting';
  let link: object = {};
  const set = (next: PubSubStatus) => {
    if (status === next) return;
    status = next;
    for (const listener of listeners) listener(next);
  };
  const pubsub: PubSub = {
    publish: () => Promise.resolve(undefined),
    subscribe: () => {
      set('connecting');
      return () => undefined;
    },
    status: () => status,
    onStatus: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    connection: () => link,
    close: () => undefined,
  };
  return {
    pubsub,
    acknowledge: () => set('connected'),
    reconnect: () => {
      set('down');
      link = {};
      set('connected');
    },
    replaceLink: () => {
      set('connecting');
      link = {};
      set('connected');
    },
  };
}

function topicQuery(name: string): QueryDef<unknown> {
  return {
    storage: 'entities',
    authority: 'server',
    name,
    run: () => Promise.resolve({}),
    hydrates: [],
    entryChannel: () => [`room:${name}`],
  };
}

function mergeDepsFor(db: MergeApplierDeps['db']): MergeApplierDeps {
  return {
    db,
    registry: {},
    bus: createTableChangeBus(),
    clientId: 'device',
    env: {
      actorId: 'actor',
      deviceId: 'device',
      accountId: null,
      isAnon: true,
      now: () => new Date(0),
      createId: () => 'fixture-id',
    },
  };
}

async function openApp() {
  const { timers } = createHarnessClock();
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  const mergeDeps = mergeDepsFor(db);
  const loads: string[][] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries: (batch) =>
      new Promise((resolve) => {
        loads.push(batch.map((query) => query.name));
        resolve(batch.map(() => ({ status: 'not_modified' as const })));
      }),
    getMergeDeps: () => mergeDeps,
    onError: () => undefined,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const queryRegistry: QueryRegistry = {
    profile: topicQuery('profile'),
    board: topicQuery('board'),
  };
  const socket = socketPubSub();
  runtime.start();
  const profile = runtime.subscribe({ name: 'profile', params: {} });
  await profile.waitForFirstSync();
  const detach = attachPush({
    pubsub: socket.pubsub,
    runtime,
    queryRegistry,
    getChannelsCtx: () => ({ actorId: 'actor' }),
    remakePubSub: () => socket.pubsub,
    db,
    timers,
    now: () => 0,
  });
  await settle();
  socket.acknowledge();
  await settle();
  loads.length = 0;
  return {
    runtime,
    socket,
    loads,
    close: async () => {
      detach();
      profile.unsubscribe();
      await runtime.stopAndDrain();
      await db.disconnect();
    },
  };
}

// regression: every-new-live-topic-reloads-every-query
test('following one more topic rereads its queries and no others', async () => {
  const app = await openApp();
  try {
    await app.runtime
      .subscribe({ name: 'board', params: {} })
      .waitForFirstSync();
    await settle();
    app.loads.length = 0;

    app.socket.acknowledge();
    await settle();

    expect(app.loads).toEqual([['board']]);
  } finally {
    await app.close();
  }
});

test('a dropped link rereads every query once it is back', async () => {
  const app = await openApp();
  try {
    app.socket.reconnect();
    await settle();

    expect(app.loads.flat()).toContain('profile');
  } finally {
    await app.close();
  }
});

test('a link replaced while connecting rereads every query', async () => {
  const app = await openApp();
  try {
    app.socket.replaceLink();
    await settle();

    expect(app.loads).toEqual([['profile']]);
  } finally {
    await app.close();
  }
});
