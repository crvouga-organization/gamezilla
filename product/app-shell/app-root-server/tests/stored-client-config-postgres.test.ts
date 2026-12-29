import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { retypeSql } from '@platform/sql-shared/sql';
import {
  MOST_KEPT_CONFIG_VALUES,
  readStoredClientConfig,
} from '@product/app-config-shared/stored-client-config';
import fc from 'fast-check';

const STAMP = '2026-12-14T12:00:00.000Z';
const POLICY = { version: 1, rules: 'x'.repeat(19_000) };

async function openDatabase() {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 41 });
  await db.connect();
  await db.run(sql`CREATE TABLE client_config (
    id TEXT PRIMARY KEY, value JSONB, created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ, deleted_at TIMESTAMPTZ)`);
  return db;
}

function put(db: SqlClient, id: string, value: unknown) {
  const text = JSON.stringify(value);
  return db.run(sql`
    INSERT INTO client_config (id, value, updated_at)
    VALUES (${id}, ${text}, ${STAMP})
    ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value, deleted_at = NULL`);
}

function weighing(db: SqlClient) {
  let bytes = 0;
  const watched = Object.assign(Object.create(db), {
    query: async (query: Parameters<SqlClient['query']>[0]) => {
      const rows = await db.query(query);
      bytes += JSON.stringify(rows).length;
      return rows;
    },
  });
  return {
    db: watched,
    taken: () => {
      const taken = bytes;
      bytes = 0;
      return taken;
    },
  };
}

function plain(value: unknown): unknown {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function parsing(db: SqlClient): SqlClient {
  return Object.assign(Object.create(db), {
    query: async (query: Parameters<SqlClient['query']>[0]) =>
      (await db.query(retypeSql<Record<string, unknown>>(query))).map(
        (row) => ({ ...row, value: plain(row['value']) })
      ),
  });
}

async function read(db: SqlClient, ids?: readonly string[]) {
  const rows = await readStoredClientConfig(db, ids);
  return rows.map((row) => [
    row['id'],
    plain(row['value']),
    row['deleted_at'] !== null,
  ]);
}

async function stored(db: SqlClient, ids?: readonly string[]) {
  const rows = await db.query(
    sql<
      Record<string, unknown>
    >`SELECT id, value, deleted_at FROM client_config ORDER BY id`
  );
  return rows
    .map((row) => [row['id'], plain(row['value']), row['deleted_at'] !== null])
    .filter(
      ([id, , deleted]) =>
        ids === undefined || (ids.includes(String(id)) && !deleted)
    );
}

test('a setting leaves the database once and is then only confirmed', async () => {
  const db = await openDatabase();
  await put(db, 'permission_policy', POLICY);
  await put(db, 'billing_enabled', true);
  const watched = weighing(db);
  const first = await read(watched.db, ['permission_policy']);
  expect(watched.taken()).toBeGreaterThan(19_000);
  expect(await read(watched.db, ['permission_policy'])).toEqual(first);
  expect(watched.taken()).toBeLessThan(200);
  expect(await read(watched.db)).toEqual(await stored(db));
  expect(watched.taken()).toBeLessThan(400);
});

test('a change is seen by the very next read even when nobody moved its date', async () => {
  const db = await openDatabase();
  await put(db, 'permission_policy', { admins: ['old'] });
  await read(db);
  await db.run(
    sql`UPDATE client_config SET value = ${'{"admins":["new"]}'} WHERE id = ${'permission_policy'}`
  );
  expect(await read(db, ['permission_policy'])).toEqual([
    ['permission_policy', { admins: ['new'] }, false],
  ]);
});

test('two databases never share a setting', async () => {
  const [here, there] = [await openDatabase(), await openDatabase()];
  await put(here, 'billing_enabled', true);
  await put(there, 'billing_enabled', false);
  expect(await read(here)).toEqual([['billing_enabled', true, false]]);
  expect(await read(there)).toEqual([['billing_enabled', false, false]]);
});

test('a kept setting cannot be changed by a reader', async () => {
  const db = await openDatabase();
  await put(db, 'permission_policy', { admins: ['one'] });
  const [first] = await readStoredClientConfig(parsing(db));
  const [again] = await readStoredClientConfig(parsing(db));
  const policy = Object(first?.['value']);
  expect(again?.['value']).toBe(policy);
  expect(policy).toEqual({ admins: ['one'] });
  expect(Object.isFrozen(policy)).toBe(true);
  expect(Object.isFrozen(policy.admins)).toBe(true);
});

test('a setting changed and taken back inside a save is read as it is stored', async () => {
  const db = await openDatabase();
  await put(db, 'billing_enabled', true);
  await read(db);
  await db
    .transaction(async (tx) => {
      await put(tx, 'billing_enabled', false);
      expect(await read(tx)).toEqual([['billing_enabled', false, false]]);
      throw new Error('taken back');
    })
    .catch(() => undefined);
  expect(await read(db)).toEqual([['billing_enabled', true, false]]);
  await put(db, 'billing_enabled', 'again');
  expect(await read(db)).toEqual([['billing_enabled', 'again', false]]);
});

const id = fc.constantFrom('a', 'b', 'c', 'd');
const step = fc.oneof(
  fc.record({ kind: fc.constant('put'), id, value: fc.jsonValue() }),
  fc.record({ kind: fc.constant('delete'), id }),
  fc.record({ kind: fc.constant('erase'), id }),
  fc.record({ kind: fc.constant('read'), ids: fc.uniqueArray(id) })
);

test('reads always equal what is stored, whatever happened before', async () => {
  await assertProperty(
    'kept settings equal stored settings',
    fc.asyncProperty(
      fc.array(step, { minLength: 1, maxLength: 40 }),
      fc.boolean(),
      async (steps, merged) => {
        const db = await openDatabase();
        const reader = merged ? withPostgresReadBatching(db) : db;
        for (const next of steps) {
          if ('value' in next) await put(db, next.id, next.value);
          else if ('ids' in next) {
            const ids = next.ids.length === 0 ? undefined : next.ids;
            expect(await read(reader, ids)).toEqual(await stored(db, ids));
          } else if (next.kind === 'delete')
            await db.run(
              sql`UPDATE client_config SET deleted_at = ${STAMP} WHERE id = ${next.id}`
            );
          else
            await db.run(sql`DELETE FROM client_config WHERE id = ${next.id}`);
        }
        expect(await read(reader)).toEqual(await stored(db));
      }
    ),
    { maxRuns: 60 }
  );
}, 30_000);

test('only the latest settings are kept', async () => {
  const db = await openDatabase();
  const watched = weighing(db);
  for (let round = 0; round <= MOST_KEPT_CONFIG_VALUES; round += 1) {
    await put(db, 'permission_policy', { round });
    await read(watched.db);
  }
  const versions: unknown[] = [];
  await readStoredClientConfig(
    Object.assign(Object.create(db), {
      query: (query: Parameters<SqlClient['query']>[0]) => {
        versions.push(...query.values);
        return db.query(query);
      },
    })
  );
  expect(versions).toHaveLength(MOST_KEPT_CONFIG_VALUES);
});
