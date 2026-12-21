import { afterEach, expect, test } from 'bun:test';
import {
  type Attributes,
  type Meter,
  type MeterProvider,
  metrics,
} from '@opentelemetry/api';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  commitPendingPushSeqs,
  handlePush,
} from '@pkgs/sync-engine-client-ts/attach-push-handle';
import { migrateLocalSchema } from '@pkgs/sync-engine-client-ts/local-schema-migrate';
import { buildOptimisticFanout } from '@pkgs/sync-engine-client-ts/optimistic-fanout';
import { createPushSubscriptions } from '@pkgs/sync-engine-client-ts/push-subscriptions';
import { SubscriptionRuntime } from '@pkgs/sync-engine-client-ts/subscription-runtime';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import { readLastPushSeq } from '@pkgs/sync-engine-shared-ts/push-applied';
import type { QueryDef } from '@pkgs/sync-engine-shared-ts/queries-types';
import { emptySql, unexpectedCall } from './engine-doubles';

afterEach(() => metrics.disable());

function peerOutcomes(): (readonly [string, string])[] {
  const outcomes: (readonly [string, string])[] = [];
  const meter: Meter = {
    createCounter: (name: string) => ({
      add: (_value: number, attrs?: Attributes) => {
        const target = attrs?.['app.sync.target'];
        const outcome = attrs?.['app.outcome'];
        if (
          name === 'sync.work.target' &&
          typeof target === 'string' &&
          target.startsWith('peer-') &&
          typeof outcome === 'string'
        ) {
          outcomes.push([target, outcome]);
        }
      },
    }),
    createHistogram: () => ({ record: () => {} }),
    createGauge: unexpectedCall,
    createUpDownCounter: unexpectedCall,
    createObservableGauge: unexpectedCall,
    createObservableCounter: unexpectedCall,
    createObservableUpDownCounter: unexpectedCall,
    addBatchObservableCallback: unexpectedCall,
    removeBatchObservableCallback: unexpectedCall,
  };
  const provider: MeterProvider = { getMeter: () => meter };
  metrics.setGlobalMeterProvider(provider);
  return outcomes;
}

const pubsub: PubSub = {
  publish: () => Promise.resolve(undefined),
  subscribe: () => () => undefined,
  status: () => 'connected',
  onStatus: () => () => undefined,
  close: () => undefined,
};

const movesSchema = registerTables([
  defineTable({
    domain: 'moves',
    name: 'moves',
    columns: { fen: 'text' },
  }),
]);

const movesQuery: QueryDef<unknown> = {
  storage: 'entities',
  authority: 'server',
  name: 'activeMoves',
  hydrates: ['moves'],
  run: () => Promise.resolve({ moves: [] }),
};

async function openMovesDb() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await migrateLocalSchema(db, {
    domainSchema: movesSchema,
    cacheTableNames: ['moves'],
  });
  return db;
}

function movesMergeDeps(db: SqlClientImplEmulatesSqlite, now: () => number) {
  return {
    db,
    registry: {},
    env: {
      actorId: 'reader',
      deviceId: 'phone',
      accountId: 'reader',
      isAnon: false,
      now: () => new Date(now()),
      createId: () => 'id-1',
    },
    bus: createTableChangeBus(),
    clientId: 'phone',
  };
}

async function openMovesDevice() {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const stop = installSyncPerformance(clock.now, {
    timers,
    cohort: () => 'foreground',
  });
  const db = await openMovesDb();
  const mergeDeps = movesMergeDeps(db, clock.now);
  const runtime = new SubscriptionRuntime({
    actorId: () => 'reader',
    db,
    queryRegistry: { activeMoves: movesQuery },
    postQueries: () => Promise.resolve([]),
    getMergeDeps: () => mergeDeps,
    onError: unexpectedCall,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  runtime.subscribe({ name: 'activeMoves', params: {} });
  const activeScope = runtime.listActive()[0]?.scope;
  if (activeScope === undefined) throw new Error('expected active scope');
  const bag = createPushSubscriptions({
    pubsub,
    runtime,
    queryRegistry: { activeMoves: movesQuery },
    getChannelsCtx: () => ({ actorId: 'reader' }),
    remakePubSub: () => pubsub,
    db,
    timers,
    now: clock.now,
    rowImageFanout: true,
    getMergeDeps: () => mergeDeps,
  });
  bag.topicToScopes.set('user:reader', new Set([activeScope]));
  return {
    clock,
    db,
    bag,
    activeScope,
    cleanup: async () => {
      stop();
      await db.disconnect();
    },
  };
}

function movePush(
  pushSeq: string,
  checkpoint: string,
  fen: string,
  second: number
) {
  return {
    pushSeq,
    checkpoint,
    tables: ['moves'],
    rows: {
      moves: [
        {
          id: 'm1',
          fen,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: `2026-01-01T00:00:0${String(second)}.000Z`,
          deleted_at: null,
        },
      ],
    },
  };
}

async function shownFen(db: SqlClientImplEmulatesSqlite) {
  const rows = await db.query(
    sql<{ fen: string }>`SELECT fen FROM moves WHERE id = 'm1'`
  );
  return rows[0]?.fen;
}

test('a contiguous unsubscribed push advances the pending sequence so the next change shows at once', async () => {
  const outcomes = peerOutcomes();
  const h = await openMovesDevice();
  try {
    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));
    await handlePush(h.bag, 'user:reader', { pushSeq: '2' });
    await handlePush(h.bag, 'user:reader', {
      pushSeq: '3',
      tables: ['sync_engine_operations'],
    });
    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('3');
    await handlePush(h.bag, 'user:reader', {
      pushSeq: '5',
      tables: ['sync_engine_operations'],
    });
    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('3');
    outcomes.length = 0;

    await handlePush(h.bag, 'user:reader', movePush('4', '40', 'pos-2', 2));

    expect(await shownFen(h.db)).toBe('pos-2');
    expect(outcomes).toEqual([
      ['peer-fast', 'good'],
      ['peer-tail', 'good'],
    ]);
  } finally {
    await h.cleanup();
  }
});

test('committing an earlier reload does not clear a newer push that arrived mid-commit', async () => {
  const outcomes = peerOutcomes();
  const h = await openMovesDevice();
  try {
    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));
    await handlePush(h.bag, 'user:reader', { pushSeq: '2' });
    const paused = Promise.withResolvers<undefined>();
    const entered = Promise.withResolvers<undefined>();
    const originalRun = h.db.run.bind(h.db);
    let intercepted = false;
    h.db.run = async (query) => {
      if (!intercepted && query.sql.includes('sync_engine_push_applied')) {
        intercepted = true;
        entered.resolve(undefined);
        await paused.promise;
      }
      return originalRun(query);
    };

    const commit = commitPendingPushSeqs(h.bag, [h.activeScope]);
    await entered.promise;
    await handlePush(h.bag, 'user:reader', movePush('3', '30', 'pos-2', 2));
    paused.resolve(undefined);
    await commit;

    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('3');
    outcomes.length = 0;

    await handlePush(h.bag, 'user:reader', movePush('4', '40', 'pos-3', 3));

    expect(await shownFen(h.db)).toBe('pos-3');
    expect(outcomes).toEqual([
      ['peer-fast', 'good'],
      ['peer-tail', 'good'],
    ]);
  } finally {
    await h.cleanup();
  }
});

test('a fenced push after a sequence gap shows at once and resists a delayed older push', async () => {
  const outcomes = peerOutcomes();
  const h = await openMovesDevice();
  try {
    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));
    outcomes.length = 0;

    await handlePush(h.bag, 'user:reader', movePush('3', '30', 'pos-3', 3));

    expect(await shownFen(h.db)).toBe('pos-3');
    expect(outcomes).toEqual([
      ['peer-fast', 'good'],
      ['peer-tail', 'good'],
    ]);
    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('3');
    expect(
      await readLastPushSeq(h.db, 'user:reader', { now: h.clock.now })
    ).toBe('1');

    await handlePush(h.bag, 'user:reader', movePush('2', '20', 'pos-2', 2));

    expect(await shownFen(h.db)).toBe('pos-3');
    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('3');
  } finally {
    await h.cleanup();
  }
});

test('optimistic fanout skips system broadcast topics while keeping user topics', async () => {
  const items = await buildOptimisticFanout({
    db: emptySql(),
    env: {
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(0),
      createId: () => 'id-1',
    },
    capture: {
      tables: ['publications'],
      ids: { publications: ['pub-1'] },
      images: {
        publications: [{ id: 'pub-1', owner_id: 'alice', status: 'published' }],
      },
    },
    topicMap: {
      publications: {
        topics: () => ['user:alice', 'system:game-puzzle-content'],
      },
    },
  });
  expect(items.map((item) => item.topic)).toEqual(['user:alice']);
});
