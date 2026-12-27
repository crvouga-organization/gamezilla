import { expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PubSub } from '@platform/pubsub-shared/interface';
import {
  attachPipelinedCommit,
  type SqlClient,
} from '@platform/sql-client-shared/interface';
import { transactionPrograms } from '@platform/sql-client-shared/statements';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { raw } from '@platform/sql-shared/sql';
import {
  attachPushIfConfigured,
  detachPush,
} from '@platform/sync-engine-client/attach-configured-push';
import {
  type HeldTopicInput,
  runHeldTopicProgram,
} from '@platform/sync-engine-client/held-topic-program';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { mergeDepsDouble, unexpectedCall } from './engine-doubles';

async function settle() {
  for (let turn = 0; turn < 150; turn++) await Promise.resolve();
}

function isHeldInput(input: unknown): input is HeldTopicInput {
  return (
    typeof input === 'object' &&
    input !== null &&
    'kind' in input &&
    input.kind === 'held-topics'
  );
}

function ownerBridge(rawDb: SqlClient, topicMap: TopicMap) {
  const replies: unknown[] = [];
  const order: string[] = [];
  const work = {
    order,
    gate: Promise.resolve(),
    invalidReply: false,
    uiRows: 0,
    programs: 0,
    replies,
    unavailable: false,
    afterRead: () => {},
  };
  const db: SqlClient = {
    connect: () => rawDb.connect(),
    disconnect: () => rawDb.disconnect(),
    run: (q) => rawDb.run(q),
    prepare: (q) => rawDb.prepare(q),
    query: async (q) => {
      const rows = await rawDb.query(q);
      if (q.sql.includes('SELECT *')) work.uiRows += rows.length;
      return rows;
    },
    transaction: (fn) =>
      rawDb.transaction(async (tx) => {
        transactionPrograms.set(tx, async ({ input, module }) => {
          if (module !== 'program-test.js' || !isHeldInput(input))
            return unexpectedCall();
          work.programs++;
          order.push('program-started');
          await work.gate;
          if (work.invalidReply) return { pending: false, updates: [] };
          if (work.unavailable) return null;
          const reply = await runHeldTopicProgram(tx, structuredClone(input), {
            topicMap,
            dependencies: { grants: ['places'], independent: [] },
            canSubscribe: () => true,
          });
          work.replies.push(reply);
          work.afterRead();
          order.push('program-resolved');
          return structuredClone(reply);
        });
        attachPipelinedCommit(tx, () => {
          order.push('commit-scheduled');
        });
        return fn(tx);
      }),
  };
  return { db, work };
}

async function seededDatabase() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await db.run(raw('CREATE TABLE sync_engine_mutations (deleted_at TEXT)'));
  await db.run(
    raw('CREATE TABLE sync_engine_push_applied (topic TEXT, deleted_at TEXT)')
  );
  await db.run(raw('CREATE TABLE grants (member TEXT, deleted_at TEXT)'));
  await db.run(raw('CREATE TABLE places (id TEXT, deleted_at TEXT)'));
  await db.run(raw('CREATE TABLE independent (id TEXT, deleted_at TEXT)'));
  await db.run(sql`INSERT INTO places VALUES ('first',NULL)`);
  await db.run(sql`INSERT INTO independent VALUES ('other',NULL)`);
  await db.run(sql`INSERT INTO grants VALUES ('reader',NULL), ('writer',NULL)`);
  for (let i = 0; i < 9; i++)
    await db.run(sql`INSERT INTO grants SELECT * FROM grants`);
  return db;
}

function membershipMap() {
  const calls = { grants: 0, independent: 0 };
  const topicMap: TopicMap = {
    grants: {
      topics: () => [],
      subscribeTopics(row, ctx, held) {
        calls.grants++;
        if (row['member'] !== ctx.actorId) return [];
        return (held['places'] ?? []).map(
          (place) => `room:${ctx.actorId}-${String(place['id'])}`
        );
      },
    },
    places: { topics: () => [], subscribeTopics: () => [] },
    independent: {
      topics: () => [],
      subscribeTopics: () => {
        calls.independent++;
        return ['room:independent', 'user:denied'];
      },
    },
  };
  return { topicMap, calls };
}

const queryRegistry: QueryRegistry = {
  membership: {
    storage: 'entities',
    authority: 'server',
    name: 'membership',
    run: async () => ({}),
    hydrates: ['grants', 'independent'],
    entryChannel: false,
  },
};

function topicRecorder() {
  const topics = new Set<string>();
  const subscribed: string[] = [];
  const pubsub: PubSub = {
    close: () => {},
    publish: async () => {},
    onStatus: () => () => {},
    status: () => 'connected',
    subscribe: (topic) => {
      subscribed.push(topic);
      topics.add(topic);
      return () => topics.delete(topic);
    },
  };
  return { topics, subscribed, pubsub };
}

function attachState(
  db: SqlClient,
  args: {
    registered: boolean;
    topicMap: TopicMap;
    pubsub: PubSub;
    actor: { id: string };
  }
) {
  const { registered, topicMap, pubsub, actor } = args;
  const { timers, clock } = createHarnessClock();
  const bus = createTableChangeBus();
  const getMergeDeps = () => mergeDepsDouble(db);
  const runtime = new SubscriptionRuntime({
    actorId: () => actor.id,
    timers,
    db,
    getMergeDeps,
    postQueries: unexpectedCall,
    onError: unexpectedCall,
    onSynced: unexpectedCall,
  });
  runtime.subscribe({ name: 'membership', params: {} });
  const state: Parameters<typeof attachPushIfConfigured>[0] = {
    connected: true,
    runtime,
    bus,
    outboundLive: null,
    disposePush: null,
    refreshTopics: null,
    rereadTopics: null,
    pushPubSub: null,
    options: {
      db,
      timers,
      now: clock.now,
      push: {
        createPubSub: () => pubsub,
        queryRegistry,
        topicMap,
        canSubscribe: (topic) => topic !== 'user:denied',
        heldTopicProgram: registered
          ? { module: 'program-test.js', filter: false }
          : undefined,
        getChannelsCtx: () => ({ actorId: actor.id }),
      },
    },
  };
  return { state, bus, getMergeDeps };
}

async function attach(registered = true) {
  const rawDb = await seededDatabase();
  const { topicMap, calls } = membershipMap();
  const { db, work } = ownerBridge(rawDb, topicMap);
  const actor = { id: 'reader' };
  const { topics, subscribed, pubsub } = topicRecorder();
  const { state, bus, getMergeDeps } = attachState(db, {
    registered,
    topicMap,
    pubsub,
    actor,
  });
  await attachPushIfConfigured(state, getMergeDeps);
  await settle();
  return {
    state,
    bus,
    db,
    work,
    calls,
    actor,
    topics,
    subscribed,
    close: async () => {
      detachPush(state);
      await db.disconnect();
    },
  };
}

test('configured push sends no held rows, reuses table topics for new scopes and invalidates dependencies', async () => {
  const app = await attach();
  try {
    expect([...app.topics]).toEqual(['room:reader-first', 'room:independent']);
    expect(app.work.uiRows).toBe(0);
    expect(app.calls).toEqual({ grants: 1024, independent: 1 });
    app.state.runtime.subscribe({
      name: 'membership',
      params: { other: true },
    });
    await settle();
    expect(app.work.programs).toBe(2);
    expect(app.calls).toEqual({ grants: 1024, independent: 1 });
    expect(app.work.replies.at(-1)).toEqual({
      pending: false,
      updates: [null, null],
    });
    await app.db.run(sql`UPDATE places SET id = 'second'`);
    app.bus.emit(['places']);
    await settle();
    expect(app.calls).toEqual({ grants: 2048, independent: 1 });
    expect(app.work.replies.at(-1)).toEqual({
      pending: false,
      updates: [['room:reader-second'], null],
    });
    expect([...app.topics].sort()).toEqual([
      'room:independent',
      'room:reader-second',
    ]);
    expect(app.subscribed).toHaveLength(3);
    const runtime = app.state.runtime;
    const wake = spyOn(runtime, 'wakeScopes');
    app.state.rereadTopics?.([
      'room:independent',
      'room:reader-second',
      'room:independent',
    ]);
    expect(wake).toHaveBeenCalledWith(
      runtime.listActive().map((sub) => sub.scope)
    );
    wake.mockRestore();
  } finally {
    await app.close();
  }
});

test('pending mutations defer the change and a notification during the read schedules another pass', async () => {
  const app = await attach();
  try {
    await app.db.run(sql`INSERT INTO sync_engine_mutations VALUES(NULL)`);
    await app.db.run(sql`UPDATE places SET id = 'second'`);
    app.bus.emit(['places']);
    await settle();
    expect(app.work.replies.at(-1)).toEqual({ pending: true });
    expect(app.calls.grants).toBe(1024);
    expect(app.topics.has('room:reader-first')).toBe(true);
    await app.db.run(sql`DELETE FROM sync_engine_mutations`);
    app.work.afterRead = () => {
      app.work.afterRead = () => {};
      app.actor.id = 'writer';
      app.bus.emit(['independent']);
    };
    app.bus.emit(['sync_engine_mutations']);
    await settle();
    expect(app.subscribed).not.toContain('room:reader-second');
    expect([...app.topics].sort()).toEqual([
      'room:independent',
      'room:writer-second',
    ]);
    expect(app.calls.independent).toBe(2);
    expect(app.work.programs).toBe(4);
  } finally {
    await app.close();
  }
});

test('an unregistered map and an unavailable program use local callbacks and later retry the owner', async () => {
  const local = await attach(false);
  const app = await attach();
  try {
    expect(local.work.uiRows).toBe(1026);
    expect(local.work.programs).toBe(0);
    expect(local.topics).toEqual(app.topics);
    app.work.unavailable = true;
    app.state.refreshTopics?.();
    await settle();
    expect(app.work.uiRows).toBe(1026);
    expect(app.topics).toEqual(local.topics);
    app.work.unavailable = false;
    app.state.refreshTopics?.();
    await settle();
    expect(app.work.uiRows).toBe(1026);
    expect(app.work.programs).toBe(3);
  } finally {
    await local.close();
    await app.close();
  }
});

// regression: health-held-topic-pipelined-commit-races-program
test('held topics keep the transaction open until the owner program resolves', async () => {
  const app = await attach();
  const gate = Promise.withResolvers<void>();
  try {
    app.work.gate = gate.promise;
    const mark = app.work.order.length;
    await app.db.run(sql`UPDATE places SET id = 'second'`);
    app.bus.emit(['places']);
    await settle();
    expect(app.work.order.slice(mark)).toEqual(['program-started']);
    gate.resolve();
    await settle();
    expect(app.work.order.slice(mark)).toEqual([
      'program-started',
      'program-resolved',
      'commit-scheduled',
    ]);
    expect(app.work.uiRows).toBe(0);
    expect([...app.topics].sort()).toEqual([
      'room:independent',
      'room:reader-second',
    ]);
  } finally {
    gate.resolve();
    await app.close();
  }
});

test('an aborted owner transaction falls back to the local held-row read', async () => {
  const app = await attach();
  try {
    app.work.afterRead = () => {
      throw Object.assign(new Error('Transaction tx_test is not active'), {
        code: 'E_TX_ABORTED',
      });
    };
    await app.db.run(sql`UPDATE places SET id = 'third'`);
    app.bus.emit(['places']);
    await settle();
    expect(app.work.uiRows).toBe(1026);
    expect([...app.topics].sort()).toEqual([
      'room:independent',
      'room:reader-third',
    ]);
  } finally {
    await app.close();
  }
});

test('a malformed owner reply reports the error and preserves the last subscriptions', async () => {
  const app = await attach();
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    app.work.invalidReply = true;
    await app.db.run(sql`UPDATE places SET id = 'third'`);
    app.bus.emit(['places']);
    await settle();
    expect(warn).toHaveBeenCalledWith(
      '[push] held-row topic refresh failed',
      new Error('Invalid held topic update count')
    );
    expect(app.work.uiRows).toBe(0);
    expect([...app.topics].sort()).toEqual([
      'room:independent',
      'room:reader-first',
    ]);
  } finally {
    warn.mockRestore();
    await app.close();
  }
});

test('an actor change fences the previous result, and detach fences every pending result', async () => {
  const app = await attach();
  try {
    app.work.afterRead = () => {
      app.actor.id = 'writer';
    };
    await app.db.run(sql`UPDATE places SET id = 'second'`);
    app.bus.emit(['places']);
    await settle();
    expect(app.subscribed).not.toContain('room:reader-second');
    expect(app.topics.has('room:writer-second')).toBe(true);
    app.work.afterRead = () => detachPush(app.state);
    await app.db.run(sql`UPDATE places SET id = 'third'`);
    app.bus.emit(['places']);
    await settle();
    expect(app.subscribed).not.toContain('room:writer-third');
    expect(app.topics.size).toBe(0);
  } finally {
    await app.close();
  }
});
