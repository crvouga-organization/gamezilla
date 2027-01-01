import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import sql from '@platform/sql-shared/sql';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import {
  isBinaryAssetKey,
  runBackfill,
} from '../scripts/backfill-r2-to-postgres';

const NOW = '2026-12-31T12:00:00.000Z';
const DAY = '2026-12-31';
const ALICE = '22222222-2222-4222-8222-222222222222';
const REPORT_1 = '11111111-1111-4111-8111-000000000001';
const REPORT_2 = '11111111-1111-4111-8111-000000000002';

async function openTestWorld() {
  const store = new ObjectStoreImplInMemory();
  const server = await startEmulatesPostgres({
    port: 0,
    store: new ObjectStoreImplInMemory(),
  });
  const dbScope = appPostgresDbScope();
  const { pool, sqlClient: db } = createPgPool({
    connectionString: server.url,
    dbScope,
    max: 1,
  });
  await reconcileDeclaredPostgresSchemas({
    sqlClient: db,
    dbScope,
    logger: createNoopLogger(),
    clock: { now: () => Date.parse(NOW) },
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  let seq = 0;
  return {
    store,
    db,
    base: {
      db,
      store,
      nowIso: NOW,
      createId: () => `bf-${String(++seq)}`,
    },
    close: async () => {
      await pool.end();
      await server.stop();
    },
  };
}

async function seedR2(store: ObjectStoreImplInMemory): Promise<void> {
  await seedRoomAndReport(store);
  await writeUtf8(
    store,
    `reports/${REPORT_1}/receipt.json`,
    JSON.stringify({
      reporterId: ALICE,
      issue: { id: '42', url: 'https://github.com/team/app/issues/42' },
    }),
    'application/json'
  );
  await writeUtf8(
    store,
    `reports/${REPORT_1}/report.md`,
    '# First report',
    'text/markdown'
  );
  await writeUtf8(
    store,
    `reports/${REPORT_2}/report.json`,
    JSON.stringify({
      id: REPORT_2,
      schema: 'bug-report/v1',
      createdAt: `${DAY}T11:00:00.000Z`,
      description: 'Second report',
      reporterId: ALICE,
      debugInfo: { events: [], details: [] },
    }),
    'application/json'
  );
  await writeUtf8(store, `limits/${DAY}/all/${REPORT_1}`, '', 'text/plain');
  await writeUtf8(
    store,
    `limits/${DAY}/reporters/${ALICE}/${REPORT_1}`,
    '',
    'text/plain'
  );
  await store.put(
    `reports/${REPORT_1}/screenshots/1`,
    new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    'image/png'
  );
  await store.put(
    `reports/${REPORT_1}/attachments/1`,
    new Uint8Array([1, 2, 3]),
    'application/octet-stream'
  );
}

test('copy is idempotent and verify checks canonical parity and daily counts', async () => {
  const world = await openTestWorld();
  try {
    await seedR2(world.store);
    expect(isBinaryAssetKey(`reports/${REPORT_1}/screenshots/1`)).toBe(true);
    expect(isBinaryAssetKey(`reports/${REPORT_1}/attachments/1`)).toBe(true);
    expect(isBinaryAssetKey(`reports/${REPORT_1}/report.json`)).toBe(false);

    const firstCopy = await runBackfill({
      ...world.base,
      mode: 'copy',
      prefix: 'all',
    });
    const secondCopy = await runBackfill({
      ...world.base,
      mode: 'copy',
      prefix: 'all',
    });
    expect(firstCopy).toMatchObject({
      ok: true,
      copiedRooms: 1,
      copiedBugReports: 2,
      copiedDailyLimits: 2,
    });
    expect(secondCopy).toEqual(firstCopy);

    const verified = await runBackfill({
      ...world.base,
      mode: 'verify',
      prefix: 'all',
    });
    expect(verified.ok).toBe(true);
    expect(verified.rooms).toMatchObject({
      r2Count: 1,
      pgCount: 1,
      missing: 0,
      mismatches: 0,
      ok: true,
    });
    expect(verified.bugReports).toMatchObject({
      r2Count: 2,
      pgCount: 2,
      missing: 0,
      mismatches: 0,
      dailyCountMismatches: 0,
      ok: true,
    });
  } finally {
    await world.close();
  }
}, 30_000);

test('delete-verified refuses on hash mismatch and preserves screenshots and attachments', async () => {
  const world = await openTestWorld();
  try {
    await seedR2(world.store);
    await runBackfill({ ...world.base, mode: 'copy', prefix: 'all' });
    await world.db.run(
      sql`UPDATE spaces_kept_rooms SET content_sha256 = ${'0'.repeat(64)} WHERE topic = ${'space:abc'}`
    );
    const tampered = await runBackfill({
      ...world.base,
      mode: 'verify',
      prefix: 'rooms',
    });
    expect(tampered.ok).toBe(false);
    expect(tampered.rooms?.mismatches).toBe(1);
    await expect(
      runBackfill({ ...world.base, mode: 'delete-verified', prefix: 'rooms' })
    ).rejects.toThrow('refusing delete-verified');
    expect(await world.store.head('rooms/space/abc.json')).toBe(true);

    await runBackfill({ ...world.base, mode: 'copy', prefix: 'rooms' });
    const deleted = await runBackfill({
      ...world.base,
      mode: 'delete-verified',
      prefix: 'all',
    });
    expect(deleted.ok).toBe(true);
    expect(await world.store.head('rooms/space/abc.json')).toBe(false);
    expect(await world.store.head(`reports/${REPORT_1}/report.json`)).toBe(
      false
    );
    expect(await world.store.head(`reports/${REPORT_1}/receipt.json`)).toBe(
      false
    );
    expect(await world.store.head(`limits/${DAY}/all/${REPORT_1}`)).toBe(false);
    expect(await world.store.head(`reports/${REPORT_1}/screenshots/1`)).toBe(
      true
    );
    expect(await world.store.head(`reports/${REPORT_1}/attachments/1`)).toBe(
      true
    );
  } finally {
    await world.close();
  }
}, 30_000);

async function seedRoomAndReport(store: ObjectStoreImplInMemory) {
  await writeUtf8(
    store,
    'rooms/space/abc.json',
    JSON.stringify({ z: { b: 2, a: 1 }, a: 'hello' }),
    'application/json'
  );
  await writeUtf8(
    store,
    `reports/${REPORT_1}/report.json`,
    JSON.stringify({
      schema: 'bug-report/v1',
      id: REPORT_1,
      reporterId: ALICE,
      description: 'First report',
      createdAt: `${DAY}T10:00:00.000Z`,
      debugInfo: { details: [], events: [] },
    }),
    'application/json'
  );
}
