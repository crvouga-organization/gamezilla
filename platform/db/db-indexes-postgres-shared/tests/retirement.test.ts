import { expect, test } from 'bun:test';
import { createPostgresPort } from '@pkgs/db-indexes-postgres-shared-ts/create-postgres-port';
import { indexBuildInProgress } from '@pkgs/db-indexes-postgres-shared-ts/index-usage';
import { renderDropRetiredDeclaredIndexSql } from '@pkgs/db-indexes-postgres-shared-ts/render-ddl';
import { DEFAULT_CONFIG } from '@pkgs/db-indexes-root-shared-ts/config';
import { diffOwnedIndexes } from '@pkgs/db-indexes-root-shared-ts/plan';
import { asOwnedIndexName } from '@pkgs/db-indexes-root-shared-ts/types';
import { createStubClient } from './pg-fixture';

const name = asOwnedIndexName('autoidx_notes_12345678');
const other = asOwnedIndexName('autoidx_notes_9abcdef0');
const clock = { now: () => 1_700_000_000_000 };
const target = {
  tablename: 'notes',
  indisvalid: false,
  indisunique: false,
  indisprimary: false,
  building: false,
};
const repair = {
  kind: 'repair_invalid',
  name,
  table: 'notes',
  priority: 1,
  definition: null,
  estimatedMs: 1,
} as const;

test('a stale repair never drops a replacement, unique index, primary key or active build', async () => {
  for (const rows of [
    [],
    [{ ...target, indisvalid: true }],
    [{ ...target, indisunique: true }],
    [{ ...target, indisprimary: true }],
    [{ ...target, tablename: 'users' }],
    [{ ...target, building: true }],
    [target, target],
  ]) {
    const { client, ran } = createStubClient({ query: () => rows });
    const db = createPostgresPort(client, { clock });
    const result = await db.execute(repair, clock.now() + 5000);
    expect(result.status).toBe('deferred');
    expect(ran).toEqual([]);
  }
});

test('an interrupted repair retries only after the live build ends and stays concurrent', async () => {
  let building = true;
  let attempts = 0;
  const { client, ran } = createStubClient({
    query: (text) => {
      if (text.includes('pg_stat_progress_create_index'))
        return [{ ...target, building }];
      if (text.includes('pg_settings'))
        return ['lock_timeout', 'statement_timeout'].map((name) => ({
          name,
          unit: 'ms',
          setting: '0',
        }));
      throw new Error(text);
    },
    run: (text) => {
      if (text.startsWith('DROP INDEX') && ++attempts === 1)
        throw new Error('canceling statement due to lock timeout');
    },
  });
  const db = createPostgresPort(client, { clock });
  expect(await indexBuildInProgress(client, name)).toBe(true);
  expect((await db.execute(repair, clock.now() + 500)).status).toBe('deferred');
  expect(ran).toEqual([]);
  building = false;
  expect((await db.execute(repair, clock.now() + 500)).status).toBe('deferred');
  expect((await db.execute(repair, clock.now() + 500)).status).toBe('ok');
  expect(ran.filter((q) => q.startsWith('DROP'))).toEqual(
    Array(2).fill(`DROP INDEX CONCURRENTLY IF EXISTS "${name}"`)
  );
});

const metadata = {
  name: other,
  deprecatedAt: 1,
  usageAtDeprecation: 7,
  usageEpoch: 'epoch',
};
const index = {
  ...target,
  indisvalid: true,
  indexname: other,
  method: 'btree',
  key_columns: JSON.stringify(['user_id', '"updated_at" DESC']),
  include_columns: ['body'],
  predicate: '((deleted IS NULL) AND (active = true))',
};
async function plan(
  indexname: string,
  description: string,
  idx_scan: unknown,
  epoch: string | null
) {
  const { client } = createStubClient({
    query: (text) => {
      if (text.includes('pg_description'))
        return [
          { indexname, description },
          { indexname: 'notes_pkey', description },
        ];
      if (text.includes('pg_stat_user_indexes'))
        return [{ indexrelname: other, idx_scan, epoch }];
      if (text.includes('FROM pg_index ix'))
        return [
          index,
          {
            ...index,
            indexname: 'notes_pkey',
            indisprimary: true,
            indisunique: true,
            method: 'btree',
            key_columns: ['id'],
            include_columns: null,
            predicate: null,
          },
        ];
      if (text.includes('pg_stat_user_tables'))
        return [{ relname: 'notes', n_live_tup: '51000' }];
      throw new Error(text);
    },
  });
  const db = createPostgresPort(client, { clock });
  const indexes = await db.introspectIndexes();
  const tables = await db.introspectTables();
  expect(tables).toEqual([{ name: 'notes', estimatedRows: 51000 }]);
  expect(indexes[0]).toMatchObject({
    columns: ['user_id', 'updated_at'],
    include: ['body'],
    predicate: '(deleted IS NULL) AND (active = true)',
    isOwned: true,
  });
  return diffOwnedIndexes({
    desired: [],
    indexes,
    tables,
    config: DEFAULT_CONFIG,
    now: clock.now(),
    metas: await db.readOwnedMeta(),
    usage: await db.readIndexUsage(),
  }).actions.map((a) => [a.kind, a.name]);
}

test('a copied or malformed comment cannot authorize dropping another index', async () => {
  expect(await plan(name, JSON.stringify(metadata), 7, 'epoch')).toEqual([
    ['deprecate', other],
  ]);
  for (const invalid of [
    '{',
    'null',
    '{}',
    JSON.stringify({ ...metadata, name: 'notes_pkey' }),
    JSON.stringify({ ...metadata, deprecatedAt: -1 }),
  ]) {
    expect(await plan(other, invalid, 7, 'epoch')).toEqual([
      ['deprecate', other],
    ]);
  }
});
test('retirement requires a complete observation window with trustworthy unchanged scans', async () => {
  const comment = JSON.stringify(metadata);
  expect(await plan(other, comment, '7', 'epoch')).toEqual([['drop', other]]);
  for (const scans of [8, 6, 'NaN', '9007199254740993', -1])
    expect(await plan(other, comment, scans, 'epoch')).toEqual([]);
  for (const epoch of ['restart', null])
    expect(await plan(other, comment, 7, epoch)).toEqual([]);
});

test('metadata writes quote both schema and stats epoch, cleanup tolerates a missing index only', async () => {
  const { client, ran } = createStubClient({
    query: () => [{ nspname: 'user"notes' }],
    run: (text) => {
      if (text.endsWith('IS NULL'))
        throw Object.assign(new Error('gone'), { errno: '42P01' });
    },
  });
  const db = createPostgresPort(client, { clock });
  await db.writeOwnedMeta({
    ...metadata,
    payload: '{}',
    usageEpoch: "first's epoch",
  });
  expect(ran[0]).toStartWith(`COMMENT ON INDEX "user""notes"."${other}"`);
  expect(ran[0]).toContain("first''s epoch");
  await db.writeOwnedMeta({ ...metadata, payload: '', deprecatedAt: null });
  expect(ran.at(-1)).toEndWith('IS NULL');
});

test('a declared retirement cannot target manually named or unique indexes', () => {
  const retired = 'ix_notes_0123456789abcdef';
  expect(renderDropRetiredDeclaredIndexSql(retired)).toBe(
    `DROP INDEX CONCURRENTLY IF EXISTS "${retired}"`
  );
  for (const wrong of [
    'ix_notes',
    'ix_notes_123',
    'ux_notes_0123456789abcdef',
    name,
  ])
    expect(() => renderDropRetiredDeclaredIndexSql(wrong)).toThrow();
});

test('an expired repair does not spend time probing the catalog or issue DDL', async () => {
  let probes = 0;
  const { client, ran } = createStubClient({
    query: () => {
      probes++;
      return [target];
    },
  });
  const result = await createPostgresPort(client, { clock }).execute(
    repair,
    clock.now()
  );
  expect(result.status).toBe('deferred');
  expect(probes).toBe(0);
  expect(ran).toEqual([]);
});
