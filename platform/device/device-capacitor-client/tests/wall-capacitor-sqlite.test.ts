import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { sql } from '@platform/sql-shared/sql';
import {
  createNativeSqliteClient,
  createResettableSqlFactory,
  type EncodedSqlParam,
  encodeSqlParam,
  type NativeSqliteExecuteResult,
  type NativeSqlitePlugin,
} from '../src/wall-capacitor-sqlite';

function isEncodedParam(value: unknown): value is EncodedSqlParam {
  return (
    typeof value === 'object' &&
    value !== null &&
    't' in value &&
    typeof value.t === 'string'
  );
}

function decodeParams(
  json: string
): readonly (null | number | string | Uint8Array)[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('Expected param array');
  return parsed.map((item) => {
    if (!isEncodedParam(item)) throw new Error('Invalid encoded SQL param');
    switch (item.t) {
      case 'n':
        return null;
      case 'i':
      case 'd':
        return item.v;
      case 's':
        return item.v;
      case 'u':
        return new Uint8Array(Buffer.from(item.v, 'base64'));
    }
  });
}

function encodeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] =
      v instanceof Uint8Array
        ? { __nativeBlob: Buffer.from(v).toString('base64') }
        : v;
  }
  return out;
}

function executeOnDb(
  db: Database,
  statement: string,
  paramsJson: string,
  mode: 'query' | 'run'
): NativeSqliteExecuteResult {
  const params = decodeParams(paramsJson);
  if (mode === 'query') {
    const rawRows = db.query(statement).all(...params);
    const rows = rawRows.map((row) =>
      typeof row === 'object' && row !== null
        ? encodeRow(Object.fromEntries(Object.entries(row)))
        : row
    );
    return { rows };
  }
  if (params.length === 0 && statement.includes(';')) {
    db.exec(statement);
    return { changes: 0, lastInsertRowid: 0 };
  }
  const res = db.query(statement).run(...params);
  return { changes: res.changes, lastInsertRowid: Number(res.lastInsertRowid) };
}

function createFakeNativePlugin(): NativeSqlitePlugin {
  const dbs = new Map<string, Database>();
  const openDb = (dbName: string): Database => {
    const existing = dbs.get(dbName);
    if (existing !== undefined) return existing;
    const db = new Database(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    dbs.set(dbName, db);
    return db;
  };
  return {
    async open({ dbName }) {
      openDb(dbName);
      return { ok: true };
    },
    async close({ dbName }) {
      dbs.get(dbName)?.close();
      dbs.delete(dbName);
      return { ok: true };
    },
    async reset({ dbName }) {
      dbs.get(dbName)?.close();
      dbs.delete(dbName);
      openDb(dbName);
      return { ok: true };
    },
    async execute({ dbName, sql: statement, paramsJson, mode }) {
      const db = dbs.get(dbName);
      if (db === undefined) throw new Error(`Database not open: ${dbName}`);
      return executeOnDb(db, statement, paramsJson, mode);
    },
  };
}

async function insertNestedNote(nested: SqlClient): Promise<void> {
  await nested.run(sql`INSERT INTO notes (body) VALUES (${'nested'})`);
}

test('encodes all SQLite value types deterministically', () => {
  expect(encodeSqlParam(null)).toEqual({ t: 'n' });
  expect(encodeSqlParam(undefined)).toEqual({ t: 'n' });
  expect(encodeSqlParam(true)).toEqual({ t: 'i', v: 1 });
  expect(encodeSqlParam(false)).toEqual({ t: 'i', v: 0 });
  expect(encodeSqlParam(42)).toEqual({ t: 'i', v: 42 });
  expect(encodeSqlParam(3.25)).toEqual({ t: 'd', v: 3.25 });
  expect(encodeSqlParam(Number.NaN)).toEqual({ t: 'n' });
  expect(encodeSqlParam('hello')).toEqual({ t: 's', v: 'hello' });
  expect(encodeSqlParam(new Uint8Array([1, 2, 3]))).toEqual({
    t: 'u',
    v: 'AQID',
  });
});

test('runs DDL, parameterized inserts, queries, blobs, prepared statements, and reset', async () => {
  const client = createNativeSqliteClient(
    'local-test',
    createFakeNativePlugin()
  );
  await client.connect();
  await client.run(
    sql`CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, score REAL, active INTEGER, payload BLOB)`
  );
  const blob = new Uint8Array([0, 127, 255, 42]);
  const inserted = await client.run(
    sql`INSERT INTO items (name, score, active, payload) VALUES (${'alpha'}, ${1.5}, ${true}, ${blob})`
  );
  expect(inserted.changes).toBe(1);
  expect(inserted.lastInsertRowid).toBe(1);

  const rows = await client.query<{
    id: number;
    name: string;
    score: number;
    active: number;
    payload: Uint8Array;
  }>(sql`SELECT id, name, score, active, payload FROM items WHERE id = ${1}`);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.name).toBe('alpha');
  expect(rows[0]?.score).toBe(1.5);
  expect(rows[0]?.active).toBe(1);
  expect(Array.from(rows[0]?.payload ?? [])).toEqual([0, 127, 255, 42]);

  const prepared = client.prepare<{ name: string }>(
    sql`SELECT name FROM items WHERE active = ${0}`
  );
  expect(await prepared.query([1])).toEqual([{ name: 'alpha' }]);
  expect(await prepared.query([0])).toEqual([]);

  await client.resetDatabase();
  const tables = await client.query<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'items'`
  );
  expect(tables).toEqual([]);
  await client.disconnect();
});

test('serializes concurrent queries around transactions and rolls back on failure', async () => {
  const client = createNativeSqliteClient('tx-test', createFakeNativePlugin());
  await client.connect();
  await client.run(sql`CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)`);
  const order: string[] = [];
  const txPromise = client.transaction(async (tx) => {
    order.push('tx:start');
    await tx.run(sql`INSERT INTO notes (body) VALUES (${'committed'})`);
    await Promise.resolve();
    await tx.transaction(insertNestedNote);
    order.push('tx:end');
  });
  const readPromise = client
    .query<{ body: string }>(sql`SELECT body FROM notes ORDER BY id`)
    .then((rows) => {
      order.push(`read:${rows.length}`);
      return rows;
    });

  const [, rows] = await Promise.all([txPromise, readPromise]);
  expect(order).toEqual(['tx:start', 'tx:end', 'read:2']);
  expect(rows.map((r) => r.body)).toEqual(['committed', 'nested']);

  await expect(
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO notes (body) VALUES (${'rolled-back'})`);
      throw new Error('boom');
    })
  ).rejects.toThrow('boom');

  const afterRollback = await client.query<{ body: string }>(
    sql`SELECT body FROM notes ORDER BY id`
  );
  expect(afterRollback.map((r) => r.body)).toEqual(['committed', 'nested']);
  await client.disconnect();
});

test('resettable SQL factory resets every opened database name and clears tracking', async () => {
  const resetCalls: string[] = [];
  const basePlugin = createFakeNativePlugin();
  const plugin: NativeSqlitePlugin = {
    ...basePlugin,
    async reset(options) {
      resetCalls.push(options.dbName);
      return basePlugin.reset(options);
    },
  };
  const factory = createResettableSqlFactory(plugin);
  const first = factory.createSqlClient('main-db');
  const second = factory.createSqlClient('aux-db');
  await first.connect();
  await second.connect();
  await factory.resetLocalSql();
  expect(resetCalls).toEqual(['main-db', 'aux-db']);
  await factory.resetLocalSql();
  expect(resetCalls).toEqual(['main-db', 'aux-db']);
});

test('runs a transaction ahead of queued SELECT and WITH reads without starving reads or overtaking writes', async () => {
  const base = createFakeNativePlugin();
  const seen: string[] = [];
  const plugin: NativeSqlitePlugin = {
    ...base,
    async execute(options) {
      if (options.sql !== 'BEGIN' && options.sql !== 'COMMIT') {
        seen.push(options.sql);
      }
      return base.execute(options);
    },
  };
  const client = createNativeSqliteClient('lane-test', plugin);
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  seen.length = 0;

  const firstRead = client.query<{ name: string }>(sql`SELECT 'r1' AS name`);
  const cteRead = client.query<{ name: string }>(
    sql`WITH cte AS (SELECT 'r2' AS name) SELECT name FROM cte`
  );
  const thirdRead = client.query<{ name: string }>(sql`SELECT 'r3' AS name`);
  const writeTx = client.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO moves VALUES (${'move'})`);
  });
  await Promise.all([firstRead, cteRead, thirdRead, writeTx]);
  const labels = seen.map((text) =>
    text.includes('INSERT INTO moves')
      ? 'move'
      : (/SELECT '(r\d)'/.exec(text)?.[1] ?? text)
  );
  expect(labels).toEqual(['move', 'r1', 'r2', 'r3']);

  seen.length = 0;
  await Promise.all([
    client.query<{ name: string }>(sql`SELECT 'r1' AS name`),
    client.run(sql`INSERT INTO moves VALUES (${'earlier'})`),
    client.query<{ name: string }>(sql`SELECT 'r2' AS name`),
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO moves VALUES (${'later'})`);
    }),
  ]);
  expect(
    seen.map((text) =>
      text.includes('INSERT INTO moves')
        ? 'write'
        : (/SELECT '(r\d)'/.exec(text)?.[1] ?? text)
    )
  ).toEqual(['r1', 'write', 'write', 'r2']);
  await client.disconnect();
});

test('runs a transaction ahead of a queued sync bookkeeping write', async () => {
  const base = createFakeNativePlugin();
  const seen: string[] = [];
  const plugin: NativeSqlitePlugin = {
    ...base,
    async execute(options) {
      if (options.sql !== 'BEGIN' && options.sql !== 'COMMIT') {
        seen.push(options.sql);
      }
      return base.execute(options);
    },
  };
  const client = createNativeSqliteClient('bookkeeping-test', plugin);
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  await client.run(sql`CREATE TABLE sync_engine_scope_meta (deleted_at TEXT)`);
  seen.length = 0;

  await Promise.all([
    client.query<{ name: string }>(sql`SELECT 'r1' AS name`),
    client.run(
      sql`UPDATE sync_engine_scope_meta SET deleted_at = ${'bookkeeping'}`
    ),
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO moves VALUES (${'move'})`);
    }),
  ]);

  expect(seen.map((text) => text.split(' ')[0])).toEqual([
    'INSERT',
    'SELECT',
    'UPDATE',
  ]);
  await client.disconnect();
});

test('runs foreground-local-write transactions ahead of queued background transactions and sync bookkeeping writes', async () => {
  const base = createFakeNativePlugin();
  const seen: string[] = [];
  const plugin: NativeSqlitePlugin = {
    ...base,
    async execute(options) {
      if (options.sql !== 'BEGIN' && options.sql !== 'COMMIT') {
        seen.push(options.sql);
      }
      return base.execute(options);
    },
  };
  const client = createNativeSqliteClient('fg-lane-test', plugin);
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  await client.run(
    sql`CREATE TABLE sync_engine_push_applied (topic TEXT, last_push_seq TEXT)`
  );
  seen.length = 0;

  await Promise.all([
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO moves VALUES (${'bg-merge'})`);
    }),
    client.run(
      sql`UPDATE sync_engine_push_applied SET last_push_seq = ${'push-seq'}`
    ),
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO moves VALUES (${'fg-1'})`);
    }, 'foreground-local-write'),
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO moves VALUES (${'fg-2'})`);
    }, 'foreground-local-write'),
  ]);

  expect(
    seen.map((text) =>
      text.includes('sync_engine_push_applied') ? 'push-bookkeeping' : text
    )
  ).toEqual([
    'INSERT INTO moves VALUES (?)',
    'INSERT INTO moves VALUES (?)',
    'INSERT INTO moves VALUES (?)',
    'push-bookkeeping',
  ]);
  const rows = await client.query<{ id: string }>(
    sql`SELECT id FROM moves ORDER BY rowid ASC`
  );
  expect(rows.map((row) => row.id)).toEqual(['fg-1', 'fg-2', 'bg-merge']);
  await client.disconnect();
});

test('runs foreground-local-write ahead of queued read-only-snapshot transactions and staged-blob writes', async () => {
  const base = createFakeNativePlugin();
  const seen: string[] = [];
  const plugin: NativeSqlitePlugin = {
    ...base,
    async execute(options) {
      if (options.sql !== 'BEGIN' && options.sql !== 'COMMIT') {
        seen.push(options.sql);
      }
      return base.execute(options);
    },
  };
  const client = createNativeSqliteClient('fg-snapshot-lane-test', plugin);
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  await client.run(
    sql`CREATE TABLE sync_engine_staged_blobs (id TEXT, status TEXT)`
  );
  seen.length = 0;

  await Promise.all([
    client.transaction(async (tx) => {
      await tx.query<{ id: string }>(sql`SELECT id FROM moves`);
    }, 'read-only-snapshot'),
    client.run(sql`UPDATE sync_engine_staged_blobs SET status = ${'staged'}`),
    client.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO moves VALUES (${'fg-move'})`);
    }, 'foreground-local-write'),
  ]);

  expect(seen).toEqual([
    'INSERT INTO moves VALUES (?)',
    'SELECT id FROM moves',
    'UPDATE sync_engine_staged_blobs SET status = ?',
  ]);
  await client.disconnect();
});

test('lets a foreground local-write finish without waiting for an in-flight background transaction', async () => {
  const client = createNativeSqliteClient(
    'fg-inflight-test',
    createFakeNativePlugin()
  );
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  const backgroundStarted = Promise.withResolvers<void>();
  const releaseBackground = Promise.withResolvers<void>();
  const background = client.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO moves VALUES (${'bg'})`);
    backgroundStarted.resolve();
    await releaseBackground.promise;
  });
  await backgroundStarted.promise;
  let backgroundDone = false;
  void background.then(() => {
    backgroundDone = true;
  });
  await client.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO moves VALUES (${'fg'})`);
  }, 'foreground-local-write');
  expect(backgroundDone).toBe(false);
  releaseBackground.resolve();
  await background;
  const rows = await client.query<{ id: string }>(
    sql`SELECT id FROM moves ORDER BY rowid ASC`
  );
  expect(rows.map((row) => row.id)).toEqual(['fg', 'bg']);
  await client.disconnect();
});

test('keeps later background writes behind a preempted transaction', async () => {
  const client = createNativeSqliteClient(
    'fg-order-test',
    createFakeNativePlugin()
  );
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  const backgroundStarted = Promise.withResolvers<void>();
  const releaseBackground = Promise.withResolvers<void>();
  const first = client.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO moves VALUES (${'bg-1'})`);
    backgroundStarted.resolve();
    await releaseBackground.promise;
  });
  await backgroundStarted.promise;
  const second = client.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO moves VALUES (${'bg-2'})`);
  });
  await client.transaction(async (tx) => {
    await tx.run(sql`INSERT INTO moves VALUES (${'fg'})`);
  }, 'foreground-local-write');
  releaseBackground.resolve();
  await first;
  await second;
  const ids = (
    await client.query<{ id: string }>(
      sql`SELECT id FROM moves ORDER BY rowid ASC`
    )
  ).map((row) => row.id);
  expect(ids.indexOf('bg-2')).toBeGreaterThan(ids.indexOf('bg-1'));
  await client.disconnect();
});

test('a failed BEGIN releases the lane for the next queued transaction', async () => {
  const plugin = createFakeNativePlugin();
  let fail = true;
  const statements: string[] = [];
  const client = createNativeSqliteClient('failed-begin', {
    ...plugin,
    async execute(options) {
      statements.push(options.sql);
      if (fail && options.sql === 'BEGIN') {
        fail = false;
        throw new Error('database busy');
      }
      return plugin.execute(options);
    },
  });
  await client.connect();
  const first = client.transaction(async () => 'unexpected');
  const second = client.transaction(async () => 'recovered');
  await expect(first).rejects.toThrow('database busy');
  expect(await second).toBe('recovered');
  expect(statements).toEqual(['BEGIN', 'BEGIN', 'COMMIT']);
  await client.disconnect();
});

test('clients for the same native database serialize transactions', async () => {
  const factory = createResettableSqlFactory(createFakeNativePlugin());
  const first = factory.createSqlClient('shared');
  const second = factory.createSqlClient('shared');
  await Promise.all([first.connect(), second.connect()]);
  const order: string[] = [];
  await Promise.all(
    [first, second].map((client, index) =>
      client.transaction(async (tx) => {
        order.push('start' + index);
        await tx.run(sql`CREATE TABLE IF NOT EXISTS moves (id TEXT)`);
        order.push('end' + index);
      })
    )
  );
  expect(order).toEqual(['start0', 'end0', 'start1', 'end1']);
  await first.disconnect();
});
