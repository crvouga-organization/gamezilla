import { describe, expect, test } from 'bun:test';
import type { Timers } from '@platform/clock-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { transactionProgramPreparers } from '@platform/sql-client-shared/statements';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import { createMemorySqlOwner } from '@platform/sql-client-sqlite-web-shared/memory-sql-owner';
import type {
  RpcOp,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  isRetryableTxAbort,
  RPC_ERROR_TX_PREEMPTED,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { insertRow, openBatchFixture } from './sqlite-worker.fixture';

const parkedTimers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

function recording(client: SqlClient, log: string[]): SqlClient {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    query: <T extends Record<string, unknown>>(query: Sql<T>) => {
      log.push(query.sql);
      return client.query(query);
    },
    run: (query) => {
      log.push(query.sql);
      return client.run(query);
    },
    prepare: (query) => {
      const stmt = client.prepare(query);
      return {
        query: (params) => {
          log.push(query.sql);
          return stmt.query(params);
        },
        run: (params) => {
          log.push(query.sql);
          return stmt.run(params);
        },
      };
    },
    transaction: (fn) => client.transaction(fn),
  };
}

function recordingOwner(log: string[]): SqlOwner {
  const logger = createNoopLogger();
  const owner = createMemorySqlOwner({ dbName: 'queue', logger });
  return { ...owner, open: async () => recording(await owner.open(), log) };
}

function runtimeSend(runtime: {
  handleRequest: (request: RpcRequest) => Promise<RpcResponse>;
}) {
  let nextId = 0;
  return async <O extends RpcOp>(
    op: O,
    payload: RpcRequest<O>['payload']
  ): Promise<RpcResponse> => {
    const response = await runtime.handleRequest({
      id: `rpc_${String(++nextId)}`,
      dbName: 'queue',
      op,
      payload,
    });
    if (!response.ok) {
      const error = new Error(response.error.message);
      if (response.error.code !== undefined)
        Object.assign(error, { code: response.error.code });
      throw error;
    }
    return response;
  };
}

function txIdOf(begun: RpcResponse): string {
  if (!begun.ok) throw new Error(begun.error.message);
  if (
    typeof begun.result !== 'object' ||
    begun.result === null ||
    !('txId' in begun.result) ||
    typeof begun.result.txId !== 'string'
  )
    throw new Error('beginTx returned no transaction id');
  return begun.result.txId;
}

async function writeMove(
  send: ReturnType<typeof runtimeSend>,
  name: string,
  priority?: 'foreground'
): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const txId = txIdOf(
        await send(
          'beginTx',
          priority === 'foreground' ? { priority: 'foreground' } : {}
        )
      );
      await send('txRun', {
        txId,
        sql: { sql: `INSERT INTO moves VALUES ('${name}')`, values: [] },
      });
      await send('commitTx', { txId });
      return;
    } catch (error: unknown) {
      if (!isRetryableTxAbort(error) || attempt === 7) throw error;
    }
  }
}

async function openRuntime() {
  const log: string[] = [];
  const runtime = createOwnerRuntime({
    dbName: 'queue',
    timers: parkedTimers,
    logger: createNoopLogger(),
    createOwner: () => recordingOwner(log),
  });
  await runtime.open();
  const send = runtimeSend(runtime);
  await send('run', { sql: 'CREATE TABLE moves (id TEXT)', values: [] });
  log.length = 0;
  return {
    log,
    send,
    read: (name: string) =>
      send('query', { sql: `SELECT '${name}' AS name`, values: [] }),
    write: (name: string, priority?: 'foreground') =>
      writeMove(send, name, priority),
    close: () => runtime.close(),
  };
}

function statementsOf(log: readonly string[]): string[] {
  return log
    .filter((sql) => !/^(BEGIN|COMMIT)$/.test(sql))
    .map((sql) => /'([^']+)'/.exec(sql)?.[1] ?? sql);
}

// regression: own-change-waits-behind-queued-reads
describe('a change the person makes while screens are reading', () => {
  test('does not wait for the reads already queued', async () => {
    const db = await openRuntime();
    const reads = ['a', 'b', 'c', 'd'].map((name) => db.read(name));
    await Promise.all([...reads, db.write('move')]);
    expect(statementsOf(db.log)).toEqual(['move', 'a', 'b', 'c', 'd']);
    await db.close();
  });

  test('keeps its place behind earlier writes', async () => {
    const db = await openRuntime();
    await Promise.all([
      db.read('a'),
      db.send('run', {
        sql: "INSERT INTO moves VALUES ('first')",
        values: [],
      }),
      db.read('b'),
      db.write('second'),
    ]);
    expect(statementsOf(db.log)).toEqual(['a', 'first', 'second', 'b']);
    await db.close();
  });

  test('cannot hold a queued read back without limit', async () => {
    const db = await openRuntime();
    const read = db.read('a');
    const writes = ['1', '2', '3', '4', '5', '6'].map((name) => db.write(name));
    await Promise.all([read, ...writes]);
    expect(statementsOf(db.log)).toEqual(['1', '2', '3', '4', 'a', '5', '6']);
    await db.close();
  });

  test('does not stall behind queued WITH CTE screen reads or prepared read queries', async () => {
    const db = await openRuntime();
    const prepared = await db.send('prepare', {
      sql: "SELECT 'prep' AS name",
      values: [],
    });
    if (
      !prepared.ok ||
      typeof prepared.result !== 'object' ||
      prepared.result === null ||
      !('stmtId' in prepared.result) ||
      typeof prepared.result.stmtId !== 'string'
    ) {
      throw new Error('prepare returned no statement id');
    }
    db.log.length = 0;
    const cteRead = db.send('query', {
      sql: "WITH cte AS (SELECT 'cte' AS name) SELECT name FROM cte",
      values: [],
    });
    const stmtRead = db.send('stmtQuery', {
      stmtId: prepared.result.stmtId,
      params: [],
    });
    const plainRead = db.read('plain');
    await Promise.all([cteRead, stmtRead, plainRead, db.write('move')]);
    expect(statementsOf(db.log)).toEqual(['move', 'cte', 'prep', 'plain']);
    await db.close();
  });
});

// regression: own-change-waits-behind-sync-bookkeeping
describe('a change the person makes during sync housekeeping', () => {
  test('does not wait for sync bookkeeping already queued', async () => {
    const db = await openRuntime();
    await db.send('run', {
      sql: 'CREATE TABLE sync_engine_scope_meta (deleted_at TEXT)',
      values: [],
    });
    db.log.length = 0;
    await Promise.all([
      db.read('a'),
      db.read('b'),
      db.send('run', {
        sql: "UPDATE sync_engine_scope_meta SET deleted_at = 'bookkeeping'",
        values: [],
      }),
      db.read('c'),
      db.write('move'),
    ]);
    expect(statementsOf(db.log)).toEqual([
      'move',
      'a',
      'b',
      'bookkeeping',
      'c',
    ]);
    await db.close();
  });
});

describe('a foreground local-write while background sync transactions are queued', () => {
  test('overtakes queued background transactions while preserving foreground order', async () => {
    const db = await openRuntime();
    await Promise.all([
      db.write('bg-1'),
      db.write('bg-2'),
      db.write('fg-1', 'foreground'),
      db.write('fg-2', 'foreground'),
    ]);
    expect(statementsOf(db.log)).toEqual(['fg-1', 'fg-2', 'bg-1', 'bg-2']);
    await db.close();
  });

  test('cannot starve a queued background transaction beyond the overtake cap', async () => {
    const db = await openRuntime();
    const bg = db.write('bg');
    const fgs = ['1', '2', '3', '4', '5'].map((name) =>
      db.write(`fg-${name}`, 'foreground')
    );
    await Promise.all([bg, ...fgs]);
    expect(statementsOf(db.log)).toEqual([
      'fg-1',
      'fg-2',
      'fg-3',
      'fg-4',
      'bg',
      'fg-5',
    ]);
    await db.close();
  });
});

describe('a foreground local-write while sync bookkeeping inserts and prepared statements are queued', () => {
  test('overtakes queued sync bookkeeping inserts, push cursor updates, and prepared read/bookkeeping statements', async () => {
    const db = await openRuntime();
    await db.send('run', {
      sql: 'CREATE TABLE sync_engine_scope_meta (id TEXT, deleted_at TEXT)',
      values: [],
    });
    await db.send('run', {
      sql: 'CREATE TABLE sync_engine_push_applied (topic TEXT, last_push_seq TEXT)',
      values: [],
    });
    const prepBookkeeping = await db.send('prepare', {
      sql: "UPDATE sync_engine_push_applied SET last_push_seq = 'prep-push'",
      values: [],
    });
    if (
      !prepBookkeeping.ok ||
      typeof prepBookkeeping.result !== 'object' ||
      prepBookkeeping.result === null ||
      !('stmtId' in prepBookkeeping.result) ||
      typeof prepBookkeeping.result.stmtId !== 'string'
    ) {
      throw new Error('prepare returned no statement id');
    }
    db.log.length = 0;

    await Promise.all([
      db.send('run', {
        sql: "INSERT INTO sync_engine_scope_meta (id, deleted_at) VALUES ('meta', NULL)",
        values: [],
      }),
      db.send('run', {
        sql: "UPDATE sync_engine_push_applied SET last_push_seq = 'push'",
        values: [],
      }),
      db.send('stmtRun', {
        stmtId: prepBookkeeping.result.stmtId,
        params: [],
      }),
      db.send('prepare', {
        sql: "SELECT 'late-prep' AS name",
        values: [],
      }),
      db.write('fg-move', 'foreground'),
    ]);

    expect(statementsOf(db.log)).toEqual([
      'fg-move',
      'meta',
      'push',
      'prep-push',
    ]);
    await db.close();
  });
});

describe('a foreground local-write during read-only snapshots and staged blobs', () => {
  test('overtakes queued read-only-snapshot transactions and staged-blob bookkeeping writes', async () => {
    const db = await openRuntime();
    await db.send('run', {
      sql: 'CREATE TABLE sync_engine_staged_blobs (id TEXT, status TEXT)',
      values: [],
    });
    db.log.length = 0;

    const readSnapshotOnce = async (name: string) => {
      const begun = await db.send('beginTx', { priority: 'read' });
      if (!begun.ok) throw new Error(begun.error.message);
      if (
        typeof begun.result !== 'object' ||
        begun.result === null ||
        !('txId' in begun.result) ||
        typeof begun.result.txId !== 'string'
      )
        throw new Error('beginTx returned no transaction id');
      await db.send('txQuery', {
        txId: begun.result.txId,
        sql: { sql: `SELECT '${name}' AS name`, values: [] },
      });
      await db.send('commitTx', { txId: begun.result.txId });
    };
    const readSnapshot = async (name: string) => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          await readSnapshotOnce(name);
          return;
        } catch (error: unknown) {
          if (!isRetryableTxAbort(error) || attempt === 7) throw error;
        }
      }
    };

    await Promise.all([
      readSnapshot('held-topics'),
      db.send('run', {
        sql: "UPDATE sync_engine_staged_blobs SET status = 'staged-blob'",
        values: [],
      }),
      db.write('fg-move', 'foreground'),
    ]);

    expect(statementsOf(db.log)).toEqual([
      'fg-move',
      'held-topics',
      'staged-blob',
    ]);
    await db.close();
  });
});

describe('a foreground local-write during an in-flight background transaction', () => {
  test('does not wait for the background transaction to finish', async () => {
    await using fixture = await openBatchFixture();
    const backgroundStarted = Promise.withResolvers<void>();
    const releaseBackground = Promise.withResolvers<void>();
    const background = fixture.client.transaction(async (tx) => {
      await tx.run(insertRow(1));
      backgroundStarted.resolve();
      await releaseBackground.promise;
      await tx.run(insertRow(2));
    });
    await backgroundStarted.promise;
    let backgroundDone = false;
    void background.then(() => {
      backgroundDone = true;
    });

    await fixture.client.transaction(async (tx) => {
      await tx.run(insertRow(3));
    }, 'foreground-local-write');
    expect(backgroundDone).toBe(false);

    releaseBackground.resolve();
    await background;
    const rows = await fixture.client.query<{ id: number }>(
      sql`SELECT id FROM batch_rows ORDER BY id ASC`
    );
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  test('keeps later background writes behind the preempted transaction', async () => {
    await using fixture = await openBatchFixture();
    const backgroundStarted = Promise.withResolvers<void>();
    const releaseBackground = Promise.withResolvers<void>();
    const first = fixture.client.transaction(async (tx) => {
      await tx.run(insertRow(1));
      backgroundStarted.resolve();
      await releaseBackground.promise;
      await tx.run(insertRow(2));
    });
    await backgroundStarted.promise;
    const second = fixture.client.transaction(async (tx) => {
      await tx.run(insertRow(4));
    });
    await fixture.client.transaction(async (tx) => {
      await tx.run(insertRow(3));
    }, 'foreground-local-write');
    releaseBackground.resolve();
    await first;
    await second;
    const ids = (
      await fixture.client.query<{ id: number }>(
        sql`SELECT id FROM batch_rows ORDER BY rowid ASC`
      )
    ).map((row) => row.id);
    expect(ids.indexOf(2)).toBeGreaterThan(ids.indexOf(1));
    expect(ids.indexOf(4)).toBeGreaterThan(ids.indexOf(2));
  });
});

describe('a foreground local-write during out-of-band worker program preparation', () => {
  test('foreground local-write finishes while out-of-band prepareProgram is loading in the worker', async () => {
    const prepareStarted = Promise.withResolvers<void>();
    const releasePrepare = Promise.withResolvers<void>();
    const order: string[] = [];
    await using fixture = await openBatchFixture(
      false,
      async () => ({ outcome: 'applied' }),
      async () => {
        prepareStarted.resolve();
        await releasePrepare.promise;
        order.push('prepare-done');
      }
    );
    const prepare = transactionProgramPreparers.get(fixture.client);
    if (prepare === undefined)
      throw new Error('prepareProgram handler missing on web SQL client');

    const pendingPrepare = prepare({
      module: 'program-test.js',
      input: { kind: 'prepare', target: 'replay', gamesLoaded: false },
    });
    await prepareStarted.promise;

    await fixture.client.transaction(async (tx) => {
      await tx.run(insertRow(1));
    }, 'foreground-local-write');
    order.push('fg-write-done');

    releasePrepare.resolve();
    await pendingPrepare;
    expect(order).toEqual(['fg-write-done', 'prepare-done']);
  });
});

// regression: preempted-tx-abort-reason-lost-after-later-abort
test('a late statement for a preempted transaction still reports that preemption after a later abort', async () => {
  const runtime = createOwnerRuntime({
    dbName: 'queue',
    timers: parkedTimers,
    logger: createNoopLogger(),
    createOwner: () => recordingOwner([]),
  });
  await runtime.open();
  const ask = (op: RpcOp, payload: RpcRequest['payload']) =>
    runtime.handleRequest({
      id: `rpc_${op}`,
      dbName: 'queue',
      op,
      payload,
    });
  try {
    await ask('run', {
      sql: 'CREATE TABLE moves (id TEXT)',
      values: [],
    });
    const first = await ask('beginTx', {});
    const tx1 = txIdOf(first);
    await ask('txRun', {
      txId: tx1,
      sql: { sql: "INSERT INTO moves VALUES ('held')", values: [] },
    });
    const foreground = await ask('beginTx', { priority: 'foreground' });
    const fgId = txIdOf(foreground);
    await ask('txRun', {
      txId: fgId,
      sql: { sql: "INSERT INTO moves VALUES ('fg')", values: [] },
    });
    await ask('commitTx', { txId: fgId });
    const second = await ask('beginTx', {});
    const tx2 = txIdOf(second);
    const laterForeground = await ask('beginTx', { priority: 'foreground' });
    const laterFgId = txIdOf(laterForeground);
    await ask('commitTx', { txId: laterFgId });
    await ask('rollbackTx', { txId: tx2 }).catch(() => undefined);
    const late = await ask('txRun', {
      txId: tx1,
      sql: { sql: 'SELECT 1', values: [] },
    });
    expect(late.ok).toBe(false);
    if (late.ok) return;
    expect(late.error.code).toBe(RPC_ERROR_TX_PREEMPTED);
    expect(late.error.message).not.toContain('is not active');
  } finally {
    await runtime.close();
  }
});
