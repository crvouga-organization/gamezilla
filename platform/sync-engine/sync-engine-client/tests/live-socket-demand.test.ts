import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import {
  attachPushIfConfigured,
  detachPush,
  type PushAttachState,
} from '@platform/sync-engine-client/attach-configured-push';
import { attachPush } from '@platform/sync-engine-client/attach-push';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { ListChecks } from '@platform/sync-engine-client/list-checks';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { emptySql, mergeDepsDouble } from './engine-doubles';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 120; turn += 1) await Promise.resolve();
}

function fakePubSub(live: { open: number }) {
  live.open += 1;
  let closed = false;
  return {
    publish: async () => undefined,
    subscribe: () => () => undefined,
    status: () => 'connected' as const,
    onStatus: () => () => undefined,
    close: () => {
      if (closed) return;
      closed = true;
      live.open -= 1;
    },
  };
}

test('serverDemand splits hasAccount from refcounted needsLiveSocket with idempotent releases', () => {
  const demand = createServerDemand();
  const liveEdges: boolean[] = [];
  const needReasons: string[] = [];
  demand.onNeeded((reason) => needReasons.push(reason));
  demand.onLiveSocketChange((needed) => liveEdges.push(needed));

  expect(demand.hasAccount()).toBe(false);
  expect(demand.isNeeded()).toBe(false);
  expect(demand.needsLiveSocket()).toBe(false);

  demand.need('session');
  expect(demand.hasAccount()).toBe(true);
  expect(demand.isNeeded()).toBe(true);
  expect(demand.needsLiveSocket()).toBe(false);
  expect(needReasons).toEqual(['session']);
  expect(liveEdges).toEqual([]);

  const releaseA = demand.holdLiveSocket('multiplayer');
  const releaseB = demand.holdLiveSocket('friends-list');
  expect(demand.needsLiveSocket()).toBe(true);
  expect(liveEdges).toEqual([true]);

  releaseA();
  releaseA();
  expect(demand.needsLiveSocket()).toBe(true);
  expect(liveEdges).toEqual([true]);

  releaseB();
  expect(demand.needsLiveSocket()).toBe(false);
  expect(liveEdges).toEqual([true, false]);
});

async function openDemandTestEngine(owner: 'guest' | 'member') {
  const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const demand = createServerDemand();
  if (owner === 'member') demand.need('session');
  const control = createControllableLifecycle({
    foreground: true,
    online: true,
  });
  const live = { open: 0 };
  const engine = await createLocalSyncEngine({
    db,
    localSchema: {
      domainSchema: registerTables([
        defineTable({
          domain: 'notes',
          name: 'notes',
          columns: { body: 'text' },
        }),
      ]),
      cacheTableNames: ['notes'],
    },
    mutationRegistry: {},
    getMutationEnv: () => ({
      actorId: 'acc-1',
      deviceId: 'dev-1',
      accountId: 'acc-1',
      isAnon: owner === 'guest',
      now: () => new Date(clock.now()),
      createId: () => 'id-1',
    }),
    getClientId: () => 'dev-1',
    sessionQueries: [],
    postQueries: async (requests) =>
      requests.map(() => ({ status: 'not_modified' as const })),
    postMutations: async () => ({
      ok: true,
      serverTimeMs: clock.now(),
      ackSeq: 0,
      verdicts: [],
    }),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    serverDemand: demand,
    lifecycle: control.lifecycle,
    now: clock.now,
    timers,
    createId: () => 'id-1',
    push: {
      queryRegistry: {
        notes: defineQuery({
          hydrates: ['notes'],
          name: 'notes',
          changesWith: 'owner',
          run: async () => ({ notes: [] }),
        }),
      },
      createPubSub: () => fakePubSub(live),
      getChannelsCtx: () => ({ actorId: 'acc-1' }),
    },
  });
  return { clock, db, demand, control, live, engine };
}

test('reopening a fresh guest list on this device keeps the connection idle', async () => {
  const { db, demand, live, engine } = await openDemandTestEngine('guest');
  await engine.connect();
  const notes = engine.subscribeQuery('notes', {});
  await notes.waitForFirstSync();
  await engine.disconnect();

  await engine.connect();
  await engine.subscribeQuery('notes', {}).waitForFirstSync();
  expect(demand.isNeeded()).toBe(false);
  expect(live.open).toBe(0);
  expect(engine.status.getSnapshot()).toMatchObject({
    connection: 'idle',
    hasSynced: false,
    hasEverSynced: false,
  });

  demand.need('session');
  await engine.refreshQueries();
  expect(engine.status.getSnapshot()).toMatchObject({
    connection: 'connected',
    hasSynced: true,
  });

  await engine.disconnect();
  await db.disconnect();
});

test('signed-in app open keeps /api/pubsub closed until a live socket hold is active, and closes on release or background grace', async () => {
  const { clock, db, demand, control, live, engine } =
    await openDemandTestEngine('member');
  await engine.connect();
  await settle();
  engine.ensurePush();
  await settle();
  expect(live.open).toBe(0);

  const releaseMatch = demand.holdLiveSocket('multiplayer');
  await settle();
  expect(live.open).toBe(1);

  control.setForeground(false);
  clock.advance(29_999);
  await settle();
  expect(live.open).toBe(1);
  control.setForeground(true);
  clock.advance(5_000);
  await settle();
  expect(live.open).toBe(1);

  control.setForeground(false);
  clock.advance(30_000);
  await settle();
  expect(live.open).toBe(0);
  control.setForeground(true);
  await settle();
  expect(live.open).toBe(1);

  releaseMatch();
  await settle();
  expect(live.open).toBe(0);

  await engine.disconnect();
  await db.disconnect();
});

test('mid-download release cancels push attachment cleanly', async () => {
  const { timers } = createHarnessClock();
  const db = emptySql();
  const mergeDeps = mergeDepsDouble(db);
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries: async () => [],
    getMergeDeps: () => mergeDeps,
    onError: () => undefined,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  let allowed = true;
  let opened = 0;
  const state: PushAttachState = {
    connected: true,
    canAttachPush: () => allowed,
    options: {
      db,
      timers,
      now: () => 0,
      push: {
        queryRegistry: {},
        createPubSub: () => {
          opened += 1;
          return fakePubSub({ open: 0 });
        },
        getChannelsCtx: () => ({ actorId: 'actor' }),
      },
    },
    runtime,
    bus: { subscribe: () => () => undefined },
    disposePush: null,
    refreshTopics: null,
    settleEchoes: null,
    pushPubSub: null,
  };
  const downloadGate = Promise.withResolvers<{
    attachPush: typeof attachPush;
  }>();
  const attaching = attachPushIfConfigured(
    state,
    () => mergeDeps,
    () => downloadGate.promise
  );
  allowed = false;
  downloadGate.resolve({ attachPush });
  await attaching;
  expect(opened).toBe(0);
  expect(state.disposePush).toBeNull();
  detachPush(state);
  await runtime.stopAndDrain();
});

test('ListChecks without an expected live socket settles fresh recalled scopes and asks stale or unknown ones', () => {
  const { clock, timers } = createHarnessClock({ startMs: 2_000_000 });
  const asked: string[] = [];
  const settled: string[] = [];
  const registry = {
    notes: defineQuery({
      hydrates: ['rows'],
      name: 'notes',
      changesWith: 'owner',
      run: async () => ({ rows: [] }),
    }),
  };
  const checks = new ListChecks({
    timers,
    now: clock.now,
    random: () => 0,
    tickMs: 30_000,
    registry,
    expectsLink: () => false,
    lists: () => [
      { scope: 'fresh', name: 'notes', isWatched: true },
      { scope: 'stale', name: 'notes', isWatched: true },
      { scope: 'unknown', name: 'notes', isWatched: true },
    ],
    ask: (scopes) => asked.push(...scopes),
    settle: (scopes) => settled.push(...scopes),
    leaveUnasked: () => undefined,
    onPositionsChanged: () => undefined,
    onTick: () => undefined,
  });
  checks.recall({
    schemaVersion: 'v1',
    lists: [],
    onDevice: [
      { scope: 'fresh', validatedAtMs: clock.now() - 60_000 },
      { scope: 'stale', validatedAtMs: clock.now() - 900_000 },
    ],
  });
  checks.check('all');
  expect(settled).toEqual(['fresh']);
  expect(asked).toEqual(['unknown']);
  clock.advance(2_999);
  expect(asked).toEqual(['unknown']);
  clock.advance(1);
  expect(asked).toEqual(['unknown', 'stale']);
  checks.stop();
});
