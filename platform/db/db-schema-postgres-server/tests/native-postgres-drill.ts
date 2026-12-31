import { expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { MAX_LOCKED_REWRITE_ROWS } from '@platform/db-schema-postgres-shared/lock-budget';
import { createRecordingPostgresClient } from '@platform/db-schema-shared/fake-sql-client';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import {
  type MigrationFixture,
  rolledUpgrade,
  seed,
  upgradedSchema,
  verifyRestored,
} from './checkpoint-fixture';
import {
  type Commands,
  withCluster,
  withScratch,
} from './native-postgres-cluster';
import {
  captureRecoveryPoint,
  verifyArchiveRecovery,
} from './native-postgres-pitr';
import { verifyRollingCopy } from './rolling-copy';

async function connect(root: string, database: string) {
  const { sqlClient } = await openPgClient({
    connectionString:
      'postgresql://drill@' +
      encodeURIComponent(root) +
      ':5432/' +
      database +
      '?sslmode=disable',
    dbScope: createPostgresDbScope('public'),
    clientOptions: { connectionTimeoutMillis: 3000, query_timeout: 12000 },
  });
  try {
    const location = await sqlClient.query<{ name: string; directory: string }>(
      sql`SELECT current_database() AS name, current_setting('unix_socket_directories') AS directory
          WHERE inet_client_addr() IS NULL AND current_setting('listen_addresses')=''`
    );
    expect(location).toEqual([{ name: database, directory: root }]);
  } catch (error) {
    await sqlClient.disconnect();
    throw error;
  }
  const fixture: MigrationFixture = {
    dialect: 'postgres',
    client: sqlClient,
    reconcile: (schema) => postgres(schema, sqlClient).reconcile(),
  };
  return {
    fixture,
    sqlClient,
    [Symbol.asyncDispose]: () => sqlClient.disconnect(),
  };
}

async function dumpDuringWrite(
  root: string,
  client: PostgresSqlClient,
  cmd: Commands
) {
  await using contender = await connect(root, 'postgres');
  const rollback = new Error('abort pending write after backup');
  await expect(
    client.transaction(async (tx) => {
      await tx.run(sql`UPDATE rounds SET score=-1 WHERE id='0001'`);
      await expect(
        contender.sqlClient.transaction(async (other) => {
          await other.run(sql`SET LOCAL lock_timeout = '100ms'`);
          await other.run(sql`UPDATE rounds SET score=0 WHERE id='0001'`);
        })
      ).rejects.toThrow(/lock timeout/i);
      const rows = await contender.sqlClient.query<{ score: number }>(
        sql`SELECT score FROM rounds WHERE id='0001'`
      );
      expect(rows).toEqual([{ score: 2 ** 32 + 1 }]);
      cmd('pg_dump', '-w', '-Fc', '-f', 'before.dump', 'postgres');
      throw rollback;
    })
  ).rejects.toBe(rollback);
}

type ExplainRow = { 'QUERY PLAN': string };

async function verifyIndexes(client: PostgresSqlClient) {
  await client.run(sql`ANALYZE rounds`);
  for (const probe of [
    sql<ExplainRow>`EXPLAIN SELECT id FROM rounds WHERE receipt='r-0001'`,
    sql<ExplainRow>`EXPLAIN SELECT id FROM rounds WHERE score=4294967297`,
  ]) {
    const rows = await client.query(probe);
    expect(
      rows.some((row) => /Index (Only )?Scan/.test(row['QUERY PLAN']))
    ).toBe(true);
  }
  const invalid = await client.query<{ name: string }>(
    sql`SELECT indexrelid::regclass::text AS name FROM pg_index WHERE indrelid='rounds'::regclass AND NOT indisvalid`
  );
  expect(invalid).toEqual([]);
}

function restore(cmd: Commands, db: string, archive: string) {
  cmd('createdb', '-w', '--template=template0', db);
  cmd(
    'pg_restore',
    '-w',
    '--exit-on-error',
    '--single-transaction',
    '--no-owner',
    '--no-privileges',
    '-d',
    db,
    archive
  );
}

function verifyTruncatedArchive(cmd: Commands, root: string) {
  const bytes = readFileSync(join(root, 'after.dump'));
  writeFileSync(
    join(root, 'truncated.dump'),
    bytes.subarray(0, Math.floor(bytes.length / 2))
  );
  expect(() => restore(cmd, 'corrupt', 'truncated.dump')).toThrow(
    /unexpected end of file|could not read|end of file|uncompress|incomplete data/i
  );
  const missing = cmd(
    'psql',
    '-X',
    '-w',
    '-d',
    'corrupt',
    '-At',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    "SELECT to_regclass('rounds') IS NULL"
  );
  expect(missing.trim()).toBe('t');
}

async function verifyOversizedRewrite(root: string, cmd: Commands) {
  restore(cmd, 'oversized', 'before.dump');
  await using large = await connect(root, 'oversized');
  const client = large.sqlClient;
  const rejectedSize = MAX_LOCKED_REWRITE_ROWS + 1;
  await client.run(sql`INSERT INTO rounds(id,receipt,verdict,score)
            SELECT 'batch-'||n, 'new-'||n, 'draw', n
            FROM generate_series(1,${rejectedSize}::integer - (SELECT COUNT(*)::integer FROM rounds)) AS n`);
  await expect(large.fixture.reconcile(upgradedSchema)).rejects.toThrow(
    'a backfill computed from other columns rewrites every row'
  );
  expect(
    await client.query<{ rows: number }>(
      sql`SELECT count(*)::int AS rows FROM rounds`
    )
  ).toEqual([{ rows: rejectedSize }]);
  await verifyNoSummary(client);
}

async function verifyNoSummary(client: MigrationFixture['client']) {
  expect(
    await client.query<{ name: string }>(
      sql`SELECT column_name AS name FROM information_schema.columns WHERE table_schema='public' AND table_name='rounds' AND column_name='summary'`
    )
  ).toEqual([]);
}

async function verifyInterruptedExpansion(client: PostgresSqlClient) {
  let updates = 0;
  await expect(
    client.transaction(async (tx) => {
      const fault = createRecordingPostgresClient(client.dbScope, {
        query: (q) => tx.query(q),
        run: async (q) => {
          if (/^UPDATE\b/i.test(q.sql) && ++updates === 2) {
            await tx.run(sql`DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM rounds WHERE id='0001' AND summary IS NOT NULL) THEN
              RAISE EXCEPTION 'injected failure after initial backfill';
            END IF;
          END $$`);
          }
          return tx.run(q);
        },
      });
      await postgres(upgradedSchema, fault, {
        alreadyInTransaction: true,
        indexPhase: 'skip',
      }).reconcile();
    })
  ).rejects.toThrow('injected failure after initial backfill');
  expect(updates).toBe(2);
  await verifyNoSummary(client);
}

async function verifyIndexDeadlines(root: string, cmd: Commands) {
  cmd('createdb', '-w', '--template=template0', 'index_safety');
  await using probe = await connect(root, 'index_safety');
  await probe.sqlClient.run(sql`CREATE VIEW drill_session AS
    SELECT current_setting('data_directory') AS dir, current_setting('unix_socket_directories') AS socket,
      pg_backend_pid() AS pid,
      (SELECT setting::integer FROM pg_settings WHERE name='lock_timeout') AS lock_ms,
      (SELECT setting::integer FROM pg_settings WHERE name='statement_timeout') AS statement_ms
    WHERE current_database()='index_safety' AND current_user='drill'
      AND inet_client_addr() IS NULL AND current_setting('listen_addresses')=''`);
  await probe.sqlClient.run(sql`CREATE VIEW drill_indexes AS
    SELECT i.indexrelid::integer AS oid, c.relname AS name, i.indisvalid AS valid
    FROM pg_index i JOIN pg_class c ON i.indexrelid=c.oid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`);
  runProbe(root, '@product/app-shell-server', 'index-deadline', 'index');
}

async function verifyPuzzleRatings(root: string, cmd: Commands) {
  cmd('createdb', '-w', '--template=template0', 'puzzle_rating');
  await using probe = await connect(root, 'puzzle_rating');
  await probe.sqlClient.run(sql`CREATE VIEW rating_session AS
    SELECT pg_backend_pid() AS pid, current_setting('unix_socket_directories') AS socket,
      current_setting('data_directory') AS dir
    WHERE current_database()='puzzle_rating' AND current_user='drill'
      AND current_schema()='public' AND inet_client_addr() IS NULL AND current_setting('listen_addresses')=''`);
  runProbe(root, '@product/game-puzzle-shared', 'rating-drill', 'rating');
}

function runProbe(
  root: string,
  workspace: string,
  script: string,
  probe: string
) {
  const result = execFileSync(
    process.execPath,
    ['run', 'tests/native-' + script + '.ts', root],
    {
      cwd: workspaceByName(
        readWorkspaces(findWorkspaceRoot(import.meta.dir)),
        workspace
      ).directory,
      env: {
        PATH: process.env['PATH'],
        HOME: root,
        LD_LIBRARY_PATH: process.env['LD_LIBRARY_PATH'],
      },
      encoding: 'utf8',
      timeout: 60000,
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  );
  expect(result).toContain('PostgreSQL ' + probe + ' drill passed.');
  process.stdout.write(result);
}

async function run(root: string) {
  const { rows: expected, point } = await withCluster(
    root,
    'source',
    async (cmd) => {
      await using source = await connect(root, 'postgres');
      await seed(source.fixture);
      await dumpDuringWrite(root, source.sqlClient, cmd);
      const rows = await rolledUpgrade(source.fixture);
      await verifyIndexes(source.sqlClient);
      cmd('pg_dump', '-w', '-Fc', '-f', 'after.dump', 'postgres');
      return { rows, point: await captureRecoveryPoint(cmd, source.sqlClient) };
    }
  );
  await verifyArchiveRecovery(root, point, async () => {
    await using recovered = await connect(root, 'postgres');
    await verifyRestored(recovered.fixture, [...expected, point.row]);
    await verifyIndexes(recovered.sqlClient);
  });
  await withCluster(root, 'recovered', async (cmd) => {
    cmd('createdb', '-w', '--template=template0', 'boundary');
    cmd('createuser', '-w', 'r_9370fe');
    cmd('createuser', '-w', 'd_8620bc');
    await using boundary = await connect(root, 'boundary');
    await boundary.sqlClient.run(
      sql`CREATE VIEW delivery_session AS SELECT current_setting('unix_socket_directories') AS socket WHERE current_database()='boundary' AND current_user='drill' AND inet_client_addr() IS NULL`
    );
    runProbe(root, '@product/app-shell-server', 'delivery', 'delivery');
    await verifyIndexDeadlines(root, cmd);
    await verifyPuzzleRatings(root, cmd);
    verifyTruncatedArchive(cmd, root);
    await verifyOversizedRewrite(root, cmd);
    restore(cmd, 'original', 'before.dump');
    restore(cmd, 'upgraded', 'after.dump');
    await using old = await connect(root, 'original');
    await verifyInterruptedExpansion(old.sqlClient);
    expect(await rolledUpgrade(old.fixture)).toEqual(expected);
    await using restored = await connect(root, 'upgraded');
    await verifyRestored(restored.fixture, expected);
    await verifyIndexes(restored.sqlClient);
    await verifyRollingCopy(restored.sqlClient);
    process.stdout.write(
      cmd('postgres', '--version').trim() +
        ' restored ' +
        String(expected.length) +
        ' rows. Verified concurrent backup, bounded lock wait, indexed receipt and score lookups, backfill rollback and recovery, versioned rolling copies, truncated archive rejection and oversized rewrite refusal.\n'
    );
  });
}

if (import.meta.main) await withScratch(run);
