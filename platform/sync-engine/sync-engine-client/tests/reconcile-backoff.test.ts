import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { attachPush } from '@platform/sync-engine-client/attach-push';
import { planTopics } from '@platform/sync-engine-client/attach-push-held-rows';
import type { MergeApplierDeps } from '@platform/sync-engine-client/merge';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

const TICK_MS = 30_000;

function queryOn(name: string, topics: readonly string[]): QueryDef<unknown> {
  return {
    storage: 'entities',
    authority: 'server',
    name,
    run: async () => ({}),
    hydrates: [],
    entryChannel: () => topics.map((topic) => `user:${topic}` as const),
  };
}

async function openDb() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  const mergeDeps: MergeApplierDeps = {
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
  return { db, mergeDeps };
}

function liveUpdates() {
  let current: PubSubStatus = 'connected';
  const listeners = new Set<(status: PubSubStatus) => void>();
  const pubsub: PubSub = {
    publish: async () => undefined,
    subscribe: () => () => undefined,
    status: () => current,
    onStatus: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => undefined,
  };
  const turn = (status: PubSubStatus): void => {
    current = status;
    for (const listener of listeners) listener(status);
  };
  return { turn, pubsub };
}

function countingServer() {
  const server = { version: 1 };
  const asked: string[] = [];
  const postQueries = async (
    batch: readonly { readonly name: string }[]
  ): Promise<QueryResponse[]> => {
    asked.push(...batch.map((query) => query.name));
    return batch.map(() => ({
      status: 'ok',
      tables: {},
      hash: `v${server.version}`,
      checkpoint: String(server.version),
    }));
  };
  return { server, asked, postQueries };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

function fail(error: unknown): never {
  throw error;
}

async function openApp() {
  const { clock, timers } = createHarnessClock();
  const { db, mergeDeps } = await openDb();
  const { turn, pubsub } = liveUpdates();
  const { server, asked, postQueries } = countingServer();
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries,
    getMergeDeps: () => mergeDeps,
    onError: fail,
    onSynced: () => undefined,
    timers,
    now: clock.now,
    coalesceMs: 0,
    reconcileIntervalMs: TICK_MS,
  });
  runtime.start();
  const subs = ['announced', 'partly', 'silent'].map((name) =>
    runtime.subscribe({ name, params: {} })
  );
  await Promise.all(subs.map((sub) => sub.waitForFirstSync()));
  const detach = attachPush({
    pubsub,
    runtime,
    queryRegistry: {
      announced: queryOn('announced', ['actor']),
      partly: queryOn('partly', ['actor', 'stranger']),
      silent: queryOn('silent', []),
    },
    getChannelsCtx: () => ({ actorId: 'actor' }),
    canSubscribe: (topic) => topic !== 'user:stranger',
    remakePubSub: () => pubsub,
    db,
    timers,
    now: () => 0,
  });
  await settle();
  const ticksAsking = async (name: string, ticks: number) => {
    const at: number[] = [];
    for (let tick = 1; tick <= ticks; tick += 1) {
      asked.length = 0;
      clock.advance(TICK_MS);
      await settle();
      if (asked.includes(name)) at.push(tick);
    }
    return at;
  };
  const close = async () => {
    detach();
    for (const sub of subs) sub.unsubscribe();
    await settle();
    await runtime.stopAndDrain();
    await db.disconnect();
  };
  return { runtime, server, turn, ticksAsking, close };
}

test('unchanged queries progressively back off, slower while live updates cover them (regression: idle-app-reloads-everything-every-tick)', async () => {
  const app = await openApp();
  try {
    expect(await app.ticksAsking('announced', 140)).toEqual([20, 60, 140]);
  } finally {
    await app.close();
  }
  const appSilent = await openApp();
  try {
    expect(await appSilent.ticksAsking('silent', 24)).toEqual([
      1, 3, 7, 15, 23,
    ]);
  } finally {
    await appSilent.close();
  }
});

test('a query that hears of some changes only is asked as often as one that hears of none', async () => {
  const app = await openApp();
  try {
    expect(await app.ticksAsking('partly', 32)).toEqual([1, 3, 7, 15, 23, 31]);
  } finally {
    await app.close();
  }
});

test('live updates cover a query only when it hears of every change', () => {
  const queries = {
    everything: queryOn('everything', ['actor']),
    partly: queryOn('partly', ['actor', 'stranger']),
    unpromised: {
      ...queryOn('unpromised', []),
      entryChannel: false,
      hydrates: ['spaces'],
    },
  } as const;
  const { desired, covered } = planTopics(
    {
      queryRegistry: queries,
      canSubscribe: (topic) => topic !== 'user:stranger',
    },
    Object.keys(queries).map((name) => ({ name, scope: name, params: {} })),
    { actorId: 'actor' },
    new Map([['spaces', ['room:joined']]])
  );
  expect(desired).toEqual(
    new Map([
      ['user:actor', new Set(['everything', 'partly'])],
      ['room:joined', new Set(['unpromised'])],
    ])
  );
  expect(covered).toEqual(new Set(['everything']));
});

test('a changed answer or a saved change brings a query without live updates back to every tick', async () => {
  const app = await openApp();
  try {
    await app.ticksAsking('silent', 7);
    app.server.version = 2;
    expect(await app.ticksAsking('silent', 9)).toEqual([8, 9]);

    await app.ticksAsking('silent', 20);
    app.runtime.fenceAcknowledged({
      tables: new Set(),
      untouched: new Set(),
    });
    expect(await app.ticksAsking('silent', 2)).toEqual([1]);
  } finally {
    await app.close();
  }
});

// regression: every-save-checks-every-list-again
test('a saved change asks nothing more of a query that live updates cover', async () => {
  const app = await openApp();
  try {
    await app.ticksAsking('announced', 12);
    app.runtime.fenceAcknowledged({
      tables: new Set(),
      untouched: new Set(),
    });
    expect(await app.ticksAsking('announced', 8)).toEqual([8]);
  } finally {
    await app.close();
  }
});

test('live updates that stay away for a minute trigger a reconcile that progressively backs off when idle', async () => {
  const app = await openApp();
  try {
    await app.ticksAsking('announced', 7);
    app.turn('down');
    expect(await app.ticksAsking('announced', 10)).toEqual([2, 4, 8]);
  } finally {
    await app.close();
  }
});
