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
import type { QueryDef } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryResponse } from '@pkgs/sync-engine-shared-ts/v2';

const TICK_MS = 30_000;

function queryOn(name: string, topics: readonly string[]): QueryDef<unknown> {
  return {
    storage: 'entities',
    authority: 'server',
    name,
    run: () => Promise.resolve({}),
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
  const live: { status: PubSubStatus } = { status: 'connected' };
  const pubsub: PubSub = {
    publish: () => Promise.resolve(undefined),
    subscribe: () => () => undefined,
    status: () => live.status,
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  return { live, pubsub };
}

function countingServer() {
  const server = { version: 1 };
  const asked: string[] = [];
  const postQueries = (
    batch: readonly { readonly name: string }[]
  ): Promise<QueryResponse[]> =>
    new Promise<QueryResponse[]>((resolve) => {
      asked.push(...batch.map((query) => query.name));
      resolve(
        batch.map(() => ({
          status: 'ok',
          tables: {},
          hash: `v${server.version}`,
          checkpoint: String(server.version),
        }))
      );
    });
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
  const { live, pubsub } = liveUpdates();
  const { server, asked, postQueries } = countingServer();
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries,
    getMergeDeps: () => mergeDeps,
    onError: fail,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: TICK_MS,
  });
  runtime.start();
  const subs = ['announced', 'silent'].map((name) =>
    runtime.subscribe({ name, params: {} })
  );
  await Promise.all(subs.map((sub) => sub.waitForFirstSync()));
  const detach = attachPush({
    pubsub,
    runtime,
    queryRegistry: {
      announced: queryOn('announced', ['actor']),
      silent: queryOn('silent', []),
    },
    getChannelsCtx: () => ({ actorId: 'actor' }),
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
  return { runtime, server, live, ticksAsking, close };
}

test('unchanged queries progressively back off whether push-covered or not (regression: idle-app-reloads-everything-every-tick)', async () => {
  const app = await openApp();
  try {
    expect(await app.ticksAsking('announced', 32)).toEqual([1, 3, 7, 15, 31]);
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

test('a changed answer or a saved change brings a query back to every tick', async () => {
  const app = await openApp();
  try {
    await app.ticksAsking('announced', 7);
    app.server.version = 2;
    expect(await app.ticksAsking('announced', 9)).toEqual([8, 9]);

    await app.ticksAsking('announced', 20);
    app.runtime.fenceAcknowledged(new Set());
    expect(await app.ticksAsking('announced', 2)).toEqual([1]);
  } finally {
    await app.close();
  }
});

test('losing live updates triggers an immediate reconcile then progressively backs off when idle', async () => {
  const app = await openApp();
  try {
    await app.ticksAsking('announced', 7);
    app.live.status = 'down';
    expect(await app.ticksAsking('announced', 10)).toEqual([1, 3, 7]);
  } finally {
    await app.close();
  }
});
