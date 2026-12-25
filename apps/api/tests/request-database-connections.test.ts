import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqlClientForBoot } from '@apps/product-api-ts/boot-dependencies';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import sql from '@pkgs/sql-root-shared-ts/sql';

const DEFAULT_REQUEST_CONNECTIONS = 1;
const QUERY_BATCH_CONNECTIONS = 3;
const MAX_BATCHES = 200;

const sessions = new Set<number>();
const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-request-connections-')),
  onLog: (entry) => {
    if (entry.sql.includes('load_row')) sessions.add(entry.pid);
  },
});

afterAll(async () => {
  await pg.stop();
});

test('a simple request defaults to a single database connection', async () => {
  const db = await openSqlClientForBoot({
    env: {},
    secretStore: createApiSecretStore({}, () => 0),
    databaseUrlOverride: pg.url,
    dbScope: appPostgresDbScope(),
    now: () => 0,
  });
  try {
    await Promise.all(
      Array.from({ length: 10 }, (_, row) =>
        db.query(sql<{ load_row: number }>`SELECT ${row} AS load_row`)
      )
    );
    expect(sessions.size).toBe(DEFAULT_REQUEST_CONNECTIONS);
  } finally {
    await db.disconnect();
  }
});

// regression: full-load-queued-behind-four-database-sessions
test('a batched query request opens its read-lane connections before reading', async () => {
  const db = await openSqlClientForBoot({
    env: {},
    secretStore: createApiSecretStore({}, () => 0),
    databaseUrlOverride: pg.url,
    dbScope: appPostgresDbScope(),
    connections: QUERY_BATCH_CONNECTIONS,
    expectedReads: 30,
    now: () => 0,
  });
  try {
    let open = 0;
    for (
      let ask = 0;
      ask < MAX_BATCHES && open < QUERY_BATCH_CONNECTIONS;
      ask += 1
    ) {
      const [row] = await db.query(
        sql<{
          open: number;
        }>`SELECT COUNT(*)::int AS open FROM pg_stat_activity`
      );
      open = row?.open ?? 0;
    }
    expect(open).toBe(QUERY_BATCH_CONNECTIONS);
  } finally {
    await db.disconnect();
  }
});
