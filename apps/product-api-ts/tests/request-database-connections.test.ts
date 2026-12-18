import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqlClientForBoot } from '@apps/product-api-ts/boot-dependencies';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { supportsCoalescedJsonReads } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

const WORKER_SIMULTANEOUS_CONNECTIONS = 6;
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

// regression: full-load-queued-behind-four-database-sessions
test('a request spreads its reads over every Worker connection but the one kept for a fetch', async () => {
  const db = await openSqlClientForBoot({
    env: {},
    secretStore: createApiSecretStore({}, () => 0),
    databaseUrlOverride: pg.url,
    dbScope: appPostgresDbScope(),
    now: () => 0,
  });
  try {
    for (
      let batch = 0;
      batch < MAX_BATCHES &&
      sessions.size < WORKER_SIMULTANEOUS_CONNECTIONS - 1;
      batch += 1
    ) {
      await Promise.all(
        Array.from({ length: 30 }, (_, row) =>
          db.query(sql<{ load_row: number }>`SELECT ${row} AS load_row`)
        )
      );
    }
    expect(sessions.size).toBe(WORKER_SIMULTANEOUS_CONNECTIONS - 1);
  } finally {
    await db.disconnect();
  }
});

test('a load told of its size opens its connections before it reads anything', async () => {
  const db = await openSqlClientForBoot({
    env: {},
    secretStore: createApiSecretStore({}, () => 0),
    databaseUrlOverride: pg.url,
    dbScope: appPostgresDbScope(),
    expectedReads: 30,
    now: () => 0,
  });
  try {
    let open = 0;
    for (
      let ask = 0;
      ask < MAX_BATCHES && open < WORKER_SIMULTANEOUS_CONNECTIONS - 1;
      ask += 1
    ) {
      const [row] = await db.query(
        sql<{
          open: number;
        }>`SELECT COUNT(*)::int AS open FROM pg_stat_activity`
      );
      open = row?.open ?? 0;
    }
    expect(open).toBe(WORKER_SIMULTANEOUS_CONNECTIONS - 1);
    expect(supportsCoalescedJsonReads(db)).toBe(true);
  } finally {
    await db.disconnect();
  }
});
