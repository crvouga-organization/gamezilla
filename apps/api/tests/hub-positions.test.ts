import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readHubPositions } from '@apps/api/hub-positions';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const NOW = Date.parse('2026-12-20T12:34:56.789Z');
const now = () => NOW;

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-hub-positions-')),
});

afterAll(async () => {
  await pg.stop();
});

async function withDatabase(
  work: (db: Awaited<ReturnType<typeof openRequestDb>>) => Promise<void>
): Promise<void> {
  const db = await openRequestDb(pg.url, appPostgresDbScope(), {
    now,
    connections: 1,
  });
  try {
    await work(db);
  } finally {
    await db.sqlClient.disconnect();
  }
}

test('the hub reads where topics stand, however many are asked', async () => {
  await withDatabase(async (db) => {
    if (db.kind !== 'postgres') throw new Error('expected postgres');
    await migrateHarnessPostgres({
      sqlClient: db.sqlClient,
      pool: db.pool,
      now,
    });
    for (const topics of [['user:one'], ['user:one', 'room:two']]) {
      const changed = new Map(topics.map((name) => [name, new Set(['notes'])]));
      await db.sqlClient.transaction((tx) =>
        allocateTopicPushSeqs(tx, changed, now)
      );
    }
  });
  const env = { DATABASE_URL: pg.url };

  expect(
    await readHubPositions(env, ['user:one', 'room:two', 'user:nobody'], now)
  ).toEqual({ 'user:one': '2', 'room:two': '1', 'user:nobody': '0' });

  const crowd = Array.from({ length: 2_500 }, (_, at) => `user:${String(at)}`);
  const positions = await readHubPositions(env, [...crowd, 'user:one'], now);
  expect(Object.keys(positions)).toHaveLength(2_501);
  expect(positions['user:one']).toBe('2');
}, 30_000);

test('a hub without its database says so', async () => {
  const env = { DATABASE_URL: 'postgres://localhost:1/none' };
  expect(readHubPositions(env, ['a'], now)).rejects.toThrow();
});
