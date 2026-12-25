import { afterEach, expect, test } from 'bun:test';
import {
  type Attributes,
  type Meter,
  type MeterProvider,
  metrics,
} from '@opentelemetry/api';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { installSyncPerformance } from '@platform/observability-shared/metric-contract';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  commitPendingPushSeqs,
  handlePush,
} from '@platform/sync-engine-client/attach-push-handle';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import {
  applyFullMerge,
  detachScope,
  touchScopeMeta,
} from '@platform/sync-engine-client/merge';
import { buildOptimisticFanout } from '@platform/sync-engine-client/optimistic-fanout';
import { createPushSubscriptions } from '@platform/sync-engine-client/push-subscriptions';
import {
  type Held,
  outdateEarlierAnswers,
  readHeldOf,
} from '@platform/sync-engine-client/scope-progress';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  clearRemovedPushApplied,
  readLastPushSeq,
} from '@platform/sync-engine-shared/push-applied';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';
import { emptySql, unexpectedCall } from './engine-doubles';

afterEach(() => metrics.disable());

function peerOutcomes(): Array<readonly [string, string]> {
  const outcomes: Array<readonly [string, string]> = [];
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
  publish: async () => undefined,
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
  run: async () => ({ moves: [] }),
};

const moveCount = defineQuery({
  name: 'moveCount',
  result: {
    '~standard': {
      version: 1,
      vendor: 'example',
      validate: (value: unknown) => ({ value: Number(value) }),
    },
  },
});

const peopleQuery: QueryDef<unknown> = {
  ...movesQuery,
  name: 'people',
  hydrates: ['people'],
  run: async () => ({ people: [] }),
};

const queryRegistry = {
  activeMoves: movesQuery,
  moveCount,
  people: peopleQuery,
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
    queryRegistry,
    postQueries: async () => [],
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
    queryRegistry,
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
    runtime,
    mergeDeps,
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
    const paused = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const originalRun = h.db.run.bind(h.db);
    let intercepted = false;
    h.db.run = async (query) => {
      if (!intercepted && query.sql.includes('sync_engine_push_applied')) {
        intercepted = true;
        entered.resolve();
        await paused.promise;
      }
      return originalRun(query);
    };

    const commit = commitPendingPushSeqs(h.bag, [h.activeScope]);
    await entered.promise;
    await handlePush(h.bag, 'user:reader', movePush('3', '30', 'pos-2', 2));
    paused.resolve();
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

async function reload(
  h: Awaited<ReturnType<typeof openMovesDevice>>,
  checkpoint: string,
  fen: string,
  heldWhenAsked?: Held
) {
  await applyFullMerge(h.mergeDeps, {
    scopeHash: h.activeScope,
    queryName: 'activeMoves',
    checkpoint,
    heldWhenAsked,
    hash: fen,
    tables: movePush('', checkpoint, fen, Number(fen.at(-1))).rows,
  });
}

test('a push that arrives after a newer reload undoes nothing and asks for one more reload', async () => {
  const h = await openMovesDevice();
  try {
    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));
    await reload(h, '35', 'pos-3');

    await handlePush(h.bag, 'user:reader', movePush('2', '20', 'pos-2', 2));

    expect(await shownFen(h.db)).toBe('pos-3');
    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('2');
    await handlePush(h.bag, 'user:reader', movePush('3', '30', 'pos-3', 3));
    expect(await shownFen(h.db)).toBe('pos-3');
    await handlePush(h.bag, 'user:reader', movePush('4', '40', 'pos-4', 4));
    expect(await shownFen(h.db)).toBe('pos-4');
  } finally {
    await h.cleanup();
  }
});

test('a repeated push undoes nothing after another tab forgot how far this device got', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));
    await handlePush(h.bag, 'user:reader', movePush('2', '20', 'pos-2', 2));
    await clearRemovedPushApplied(h.db, new Set(), { now: h.clock.now });
    await detachScope(h.mergeDeps, h.activeScope);

    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));

    expect(await shownFen(h.db)).toBe('pos-2');
  } finally {
    await h.cleanup();
  }
});

test('a slow answer undoes nothing after another tab left the same query', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '35', 'pos-3');
    await detachScope(h.mergeDeps, h.activeScope);

    await reload(h, '20', 'pos-2');

    expect(await shownFen(h.db)).toBe('pos-3');
    await reload(h, '40', 'pos-4');
    expect(await shownFen(h.db)).toBe('pos-4');
  } finally {
    await h.cleanup();
  }
});

test('a push of the server with the slower clock shows at once after one of the other server', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    await handlePush(h.bag, 'user:reader', movePush('1', '100', 'pos-1', 1));

    await handlePush(h.bag, 'user:reader', movePush('2', '40', 'pos-2', 2));

    expect(await shownFen(h.db)).toBe('pos-2');
    expect(h.bag.pendingTopicPushSeqs.size).toBe(0);
  } finally {
    await h.cleanup();
  }
});

test('a push that a reload of the other server already contains undoes nothing', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    await handlePush(h.bag, 'user:reader', movePush('1', '100', 'pos-1', 1));
    const heldWhenAsked = await readHeldOf(h.db, h.activeScope, 'activeMoves');
    await reload(h, '50', 'pos-3', heldWhenAsked);
    expect(await shownFen(h.db)).toBe('pos-3');

    await handlePush(h.bag, 'user:reader', movePush('2', '40', 'pos-2', 2));

    expect(await shownFen(h.db)).toBe('pos-3');
    expect(h.bag.pendingTopicPushSeqs.get('user:reader')).toBe('2');
  } finally {
    await h.cleanup();
  }
});

test('an answer that was asked for before a change arrived undoes nothing, whatever its clock says', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    const heldWhenAsked = await readHeldOf(h.db, h.activeScope, 'activeMoves');
    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));

    await reload(h, '99', 'pos-0', heldWhenAsked);

    expect(await shownFen(h.db)).toBe('pos-1');
  } finally {
    await h.cleanup();
  }
});

test('an answer that was asked for before a write was confirmed undoes nothing, whichever tab confirmed it', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    const heldWhenAsked = await readHeldOf(h.db, h.activeScope, 'activeMoves');
    await h.db.run(sql`UPDATE moves SET fen = 'mine' WHERE id = 'm1'`);
    const otherTable = outdateEarlierAnswers(
      queryRegistry,
      new Set(['people']),
      { id: 'write-1', at: '2026-01-01T00:00:00.000Z', repeated: false }
    );
    for (const statement of otherTable) await h.db.run(statement);
    expect(await readHeldOf(h.db, h.activeScope, 'activeMoves')).toEqual(
      heldWhenAsked
    );
    const sameTable = outdateEarlierAnswers(queryRegistry, new Set(['moves']), {
      id: 'write-1',
      at: '2026-01-01T00:00:00.000Z',
      repeated: false,
    });
    for (const statement of sameTable) await h.db.run(statement);

    await reload(h, '99', 'pos-0', heldWhenAsked);

    expect(await shownFen(h.db)).toBe('mine');
  } finally {
    await h.cleanup();
  }
});

test('a query of other tables on the same topic that was read later does not hold a push back', async () => {
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    h.runtime.subscribe({ name: 'people', params: {} });
    const scopes = h.runtime.listActive().map(({ scope }) => scope);
    h.bag.topicToScopes.set('user:reader', new Set(scopes));
    const now = () => new Date(h.clock.now());
    for (const scopeHash of scopes.filter((scope) => scope !== h.activeScope))
      await touchScopeMeta(
        h.db,
        { scopeHash, checkpoint: '30', hash: 'nobody' },
        now
      );

    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));

    expect(await shownFen(h.db)).toBe('pos-1');
    expect(h.bag.pendingTopicPushSeqs.size).toBe(0);
  } finally {
    await h.cleanup();
  }
});

test('a computed result that was read later does not hold a push back', async () => {
  const outcomes = peerOutcomes();
  const h = await openMovesDevice();
  try {
    await reload(h, '5', 'pos-0');
    h.runtime.subscribe({ name: 'moveCount', params: {} });
    const scopes = h.runtime.listActive().map(({ scope }) => scope);
    h.bag.topicToScopes.set('user:reader', new Set(scopes));
    const now = () => new Date(h.clock.now());
    for (const scopeHash of scopes.filter((scope) => scope !== h.activeScope))
      await touchScopeMeta(
        h.db,
        { scopeHash, checkpoint: '30', hash: 'one move' },
        now
      );

    await handlePush(h.bag, 'user:reader', movePush('1', '10', 'pos-1', 1));

    expect(await shownFen(h.db)).toBe('pos-1');
    expect(outcomes).toEqual([
      ['peer-fast', 'good'],
      ['peer-tail', 'good'],
    ]);
  } finally {
    await h.cleanup();
  }
});

test('optimistic fanout skips system broadcast topics while keeping user topics', async () => {
  let calls = 0;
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
        topics: () => {
          calls++;
          return ['user:alice', 'system:game-puzzle-content'];
        },
        rowImage: {
          companionRows: () =>
            new Map([['user:other', { publications: [{ id: 'pub-2' }] }]]),
        },
      },
    },
  });
  expect(calls).toBe(1);
  expect(items.map((item) => item.topic)).toEqual(['user:alice']);
});
