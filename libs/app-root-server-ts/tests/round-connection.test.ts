import { expect, test } from 'bun:test';
import {
  ROUND_DELIVERY_BATCH_SIZE,
  withRoundConnection,
} from '@libs/app-root-server-ts/round-connection';
import { runScheduledOutboxRound } from '@libs/app-root-server-ts/scheduled-outbox-round';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutboxPostgres } from '@pkgs/outbox-shared-ts/reconcile';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { reconcileSyncEnginePostgres } from '@pkgs/sync-engine-shared-ts/reconcile-sync-engine-postgres';

const Ping = createMessageNamespace('outbox', 'round-connection')(
  'ping',
  (value): value is { n: number } =>
    isPlainRecord(value) && typeof value['n'] === 'number'
);

function serverThatDropsIdleConnections(db: SqlClient) {
  const open = new Set<{ dropped: boolean }>();
  let opened = 0;
  const connect = async () => {
    const socket = { dropped: false };
    open.add(socket);
    opened += 1;
    const alive = () => {
      if (socket.dropped) throw new Error('Connection terminated unexpectedly');
    };
    const sqlClient: SqlClient = {
      connect: () => db.connect(),
      disconnect: () => db.disconnect(),
      query: async (query) => {
        alive();
        return db.query(query);
      },
      run: async (query) => {
        alive();
        return db.run(query);
      },
      prepare: (query) => db.prepare(query),
      transaction: async (fn, mode) => {
        alive();
        return db.transaction(fn, mode);
      },
    };
    return {
      sqlClient,
      ping: async () => alive(),
      close: async () => {
        open.delete(socket);
        alive();
      },
    };
  };
  return {
    connect,
    dropIdle: () => {
      for (const socket of open) socket.dropped = true;
    },
    opened: () => opened,
    stillOpen: () => open.size,
  };
}

async function openOutbox() {
  let now = Date.parse('2026-12-17T12:49:00.000Z');
  const clock = { now: () => now };
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 23,
    now: () => new Date(now),
  });
  await db.connect();
  await reconcileOutboxPostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  await reconcileSyncEnginePostgres(db, {
    dbScope: db.dbScope,
    alreadyInTransaction: false,
  });
  const seen: number[] = [];
  const registry = new OutboxConsumerRegistry();
  registry.register({
    id: 'work',
    on: Ping,
    handler: async (_ctx, event) => {
      seen.push(event.n);
    },
  });
  let nextId = 0;
  const createId = () => `generated-${++nextId}`;
  const env = { now: () => new Date(now), createId };
  let queued = 0;
  return {
    db,
    clock,
    createId,
    registry,
    seen,
    async passTimeAndQueueWork(ms: number) {
      now += ms;
      queued += 1;
      await db.transaction((tx) =>
        new Outbox({ tx, env }).send({
          id: `late-${queued}`,
          message: Ping({ n: queued }),
        })
      );
    },
  };
}

// regression: scheduled-round-held-its-connection-across-pauses
test('a scheduled round finishes although the database drops connections that sit idle', async () => {
  const h = await openOutbox();
  try {
    const server = serverThatDropsIdleConnections(h.db);

    await withRoundConnection(
      {
        open: server.connect,
        dbScope: h.db.dbScope,
        now: h.clock.now,
        wait: async (ms) => {
          server.dropIdle();
          await h.passTimeAndQueueWork(ms);
        },
      },
      (connected, pause, afterBatch) =>
        runScheduledOutboxRound({
          db: connected,
          clock: h.clock,
          createId: h.createId,
          consumerRegistry: h.registry,
          objectStore: new ObjectStoreImplInMemory(),
          pubsub: null,
          pause,
          afterBatch,
        })
    );

    expect(h.seen).toEqual([1, 2]);
    expect(server.opened()).toBe(3);
    expect(server.stillOpen()).toBe(0);
    const [lease] = await h.db.query(
      sql<{ held_until: string }>`SELECT held_until FROM outbox_drain_rounds`
    );
    expect(Date.parse(String(lease?.held_until))).toBeLessThanOrEqual(
      h.clock.now()
    );
  } finally {
    await h.db.disconnect();
  }
});

test('a scheduled round keeps its connection through waits it survives', async () => {
  const h = await openOutbox();
  try {
    const server = serverThatDropsIdleConnections(h.db);
    let waits = 0;

    await withRoundConnection(
      {
        open: server.connect,
        dbScope: h.db.dbScope,
        now: h.clock.now,
        wait: async (ms) => {
          waits += 1;
          await h.passTimeAndQueueWork(ms);
        },
      },
      (connected, pause, afterBatch) =>
        runScheduledOutboxRound({
          db: connected,
          clock: h.clock,
          createId: h.createId,
          consumerRegistry: h.registry,
          objectStore: new ObjectStoreImplInMemory(),
          pubsub: null,
          pause,
          afterBatch,
        })
    );

    expect(waits).toBe(2);
    expect(h.seen).toEqual([1, 2]);
    expect(server.opened()).toBe(1);
    expect(server.stillOpen()).toBe(0);
  } finally {
    await h.db.disconnect();
  }
});

test('busy rounds release the session between completed delivery batches and keep processing in order', async () => {
  const h = await openOutbox();
  try {
    const server = serverThatDropsIdleConnections(h.db);
    const jobs = ROUND_DELIVERY_BATCH_SIZE * 2 + 1;
    for (let i = 0; i < jobs; i++) await h.passTimeAndQueueWork(1);
    const processed = await withRoundConnection(
      {
        open: server.connect,
        dbScope: h.db.dbScope,
        now: h.clock.now,
        wait: async () => {},
      },
      (db, pause, afterBatch) =>
        runScheduledOutboxRound({
          db,
          clock: h.clock,
          createId: h.createId,
          consumerRegistry: h.registry,
          objectStore: new ObjectStoreImplInMemory(),
          pubsub: null,
          pause,
          afterBatch,
          limit: ROUND_DELIVERY_BATCH_SIZE,
        })
    );
    expect(processed).toBe(jobs);
    expect(h.seen).toEqual(Array.from({ length: jobs }, (_, i) => i + 1));
    expect(server.opened()).toBe(3);
    expect(server.stillOpen()).toBe(0);
  } finally {
    await h.db.disconnect();
  }
});

function countingOpener(
  server: ReturnType<typeof serverThatDropsIdleConnections>,
  statementsPerConnection: number[]
) {
  return async (onStatement: () => void) => {
    const connectionIndex = statementsPerConnection.length;
    statementsPerConnection.push(0);
    const bump = () => {
      statementsPerConnection[connectionIndex] =
        (statementsPerConnection[connectionIndex] ?? 0) + 1;
      onStatement();
    };
    const conn = await server.connect();
    const sqlClient: SqlClient = {
      ...conn.sqlClient,
      query: (q) => {
        bump();
        return conn.sqlClient.query(q);
      },
      run: (q) => {
        bump();
        return conn.sqlClient.run(q);
      },
    };
    return { ...conn, sqlClient };
  };
}

test('a round rotates connections by per-connection statement budget without aborting sparse sweeps', async () => {
  const h = await openOutbox();
  try {
    const server = serverThatDropsIdleConnections(h.db);
    const statementsPerConnection: number[] = [];
    await withRoundConnection(
      {
        open: countingOpener(server, statementsPerConnection),
        dbScope: h.db.dbScope,
        now: h.clock.now,
        wait: async () => {},
      },
      async (db) => {
        for (let i = 0; i < 90; i += 1) {
          await db.query(sql<{ ok: number }>`SELECT 1 AS ok`);
        }
      }
    );
    expect(statementsPerConnection.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...statementsPerConnection)).toBeLessThanOrEqual(40);
    expect(server.stillOpen()).toBe(0);
  } finally {
    await h.db.disconnect();
  }
});
