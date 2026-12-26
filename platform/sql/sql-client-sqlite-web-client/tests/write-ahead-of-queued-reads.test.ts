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
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import type { Sql } from '@platform/sql-shared/sql';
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

async function openRuntime() {
  const log: string[] = [];
  const runtime = createOwnerRuntime({
    dbName: 'queue',
    timers: parkedTimers,
    logger: createNoopLogger(),
    createOwner: () => recordingOwner(log),
  });
  await runtime.open();
  let nextId = 0;
  const send = async <O extends RpcOp>(
    op: O,
    payload: RpcRequest<O>['payload']
  ): Promise<RpcResponse> => {
    const response = await runtime.handleRequest({
      id: `rpc_${String(++nextId)}`,
      dbName: 'queue',
      op,
      payload,
    });
    if (!response.ok) throw new Error(response.error.message);
    return response;
  };
  await send('run', { sql: 'CREATE TABLE moves (id TEXT)', values: [] });
  log.length = 0;
  const read = (name: string) =>
    send('query', { sql: `SELECT '${name}' AS name`, values: [] });
  const write = async (name: string, priority?: 'foreground') => {
    const begun = await send(
      'beginTx',
      priority === 'foreground' ? { priority: 'foreground' } : {}
    );
    if (!begun.ok) return;
    const { result } = begun;
    if (
      typeof result !== 'object' ||
      result === null ||
      !('txId' in result) ||
      typeof result.txId !== 'string'
    )
      throw new Error('beginTx returned no transaction id');
    const { txId } = result;
    await send('txRun', {
      txId,
      sql: { sql: `INSERT INTO moves VALUES ('${name}')`, values: [] },
    });
    await send('commitTx', { txId });
  };
  return { log, send, read, write, close: () => runtime.close() };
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

    const readSnapshot = async (name: string) => {
      const begun = await db.send('beginTx', { priority: 'read' });
      if (!begun.ok) return;
      const { result } = begun;
      if (
        typeof result !== 'object' ||
        result === null ||
        !('txId' in result) ||
        typeof result.txId !== 'string'
      )
        throw new Error('beginTx returned no transaction id');
      await db.send('txQuery', {
        txId: result.txId,
        sql: { sql: `SELECT '${name}' AS name`, values: [] },
      });
      await db.send('commitTx', { txId: result.txId });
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
