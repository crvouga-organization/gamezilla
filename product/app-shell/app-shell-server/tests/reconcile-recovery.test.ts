import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { claimPostgresDataRelease } from '@product/app-shell-server/migrate';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { reconcilePostgres } from '@product/app-shell-server/reconcile-postgres';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import {
  type ClaimRow,
  completeHeldClaim,
  leaseDueDeliveries,
  OUTBOX_DELIVERY_LEASE_MS,
  type PendingEventRow,
} from '@platform/outbox-shared/delivery-claim';
import {
  openEmulatesDatabase,
  startEmulatesPostgres,
} from '@platform/postgres-emulates-server/start';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';

const dbScope = appPostgresDbScope();
const logger = createNoopLogger();
const EVENT_COUNT = 1_024;
const CONSUMERS = ['ratings', 'result-notifications'];
const STAMP = '2026-01-03T18:00:00.000Z';

async function openStore(dataDir: string) {
  const statements: string[] = [];
  const server = await startEmulatesPostgres({
    port: 0,
    dataDir,
    onLog: ({ sql }) => statements.push(sql.trim()),
  });
  const { pool, sqlClient } = createPgPool({
    connectionString: server.url,
    dbScope,
    max: 4,
  });
  return {
    sqlClient,
    statements,
    deps: {
      sqlClient,
      dbScope,
      logger,
      clock: { now: () => 0 },
      skipIndexReconcile: true,
    },
    async [Symbol.asyncDispose]() {
      try {
        await pool.end();
      } finally {
        await server.stop();
      }
    },
  };
}

async function seedResults(client: SqlClient): Promise<void> {
  const games = Array.from({ length: EVENT_COUNT }, (_, i) => i);
  await runSqlChunks(games, 128, async (chunk) => {
    const events = bulk(
      chunk.map((i) => [
        `event-${i}`,
        'match.finished',
        JSON.stringify({
          id: `game-${i}`,
          score: i % 3,
          players: ['Zoë', '棋手'],
          moves: ['e4', 'e5', '♘f3'],
        }),
        STAMP,
        `move-${i}`,
      ])
    );
    const targets = chunk.flatMap((i) =>
      CONSUMERS.map((consumer) => ({ i, consumer }))
    );
    const deliveries = bulk(
      targets.map(({ i, consumer }) => [
        `${consumer}-${i}`,
        `event-${i}`,
        consumer,
        i % 4,
        STAMP,
        i % 4 === 0 ? null : STAMP,
        i % 7 === 0 ? STAMP : null,
      ])
    );
    await client.run(
      sql`INSERT INTO outbox_events (id, type, payload, available_at, causation_id) VALUES ${events}`
    );
    await client.run(
      sql`INSERT INTO outbox_deliveries (id, event_id, consumer_id, attempts, available_at, processed_at, deleted_at) VALUES ${deliveries}`
    );
  });
}

async function resultDigest(client: SqlClient): Promise<string> {
  const events = await client.query(
    sql<PendingEventRow>`SELECT id, type, payload, available_at, causation_id FROM outbox_events ORDER BY id`
  );
  const deliveries = await client.query(
    sql<
      Record<string, unknown>
    >`SELECT id, event_id, consumer_id, attempts, available_at, processed_at, deleted_at, claimed_until FROM outbox_deliveries ORDER BY id`
  );
  expect(events).toHaveLength(EVENT_COUNT);
  expect(deliveries).toHaveLength(EVENT_COUNT * CONSUMERS.length);
  return createHash('sha256')
    .update(JSON.stringify({ events, deliveries }))
    .digest('hex');
}

async function checkpoint(dataDir: string): Promise<string> {
  await using source = await openStore(dataDir);
  await reconcilePostgres(source.deps);
  expect(await claimPostgresDataRelease(source.deps, 42)).toBe('claimed');
  await source.sqlClient.run(
    sql`ALTER TABLE outbox_deliveries DROP COLUMN last_error`
  );
  await source.sqlClient.transaction(seedResults);
  return await resultDigest(source.sqlClient);
}

async function interruptedMigration(dataDir: string, digest: string) {
  await using source = await openStore(dataDir);
  await source.sqlClient.run(
    sql`ALTER TABLE kv ADD COLUMN next_generation text`
  );
  source.statements.length = 0;
  await expect(reconcileDeclaredPostgresSchemas(source.deps)).rejects.toThrow(
    'kv.next_generation: column not declared by this build'
  );
  expect(
    source.statements.some((s) =>
      /ALTER TABLE .*outbox_deliveries.*ADD COLUMN .*last_error/i.test(s)
    )
  ).toBe(true);
  expect(
    await source.sqlClient.query(
      sql<{
        column_name: string;
      }>`SELECT column_name FROM information_schema.columns WHERE table_name = 'outbox_deliveries' AND column_name = 'last_error'`
    )
  ).toEqual([]);
  expect(await resultDigest(source.sqlClient)).toBe(digest);
}

async function verifyRestored(dataDir: string, digest: string) {
  await using restored = await openStore(dataDir);
  const { sqlClient, deps, statements } = restored;
  expect(await resultDigest(sqlClient)).toBe(digest);
  await reconcileDeclaredPostgresSchemas(deps);
  expect(await resultDigest(sqlClient)).toBe(digest);
  statements.length = 0;
  expect(await claimPostgresDataRelease(deps, 41)).toBe('superseded');
  expect(
    statements.filter((s) =>
      /\b(?:pg_catalog|pg_indexes|pg_class|pg_index|pg_attribute|pg_namespace|pg_constraint|information_schema)\b/i.test(
        s
      )
    )
  ).toEqual([]);
  statements.length = 0;
  await reconcilePostgres(deps);
  expect(statements.filter((s) => /FROM pg_attribute\b/i.test(s))).toHaveLength(
    1
  );
  expect(
    statements.filter((s) => /\b(information_schema|pg_indexes)\b/i.test(s))
  ).toEqual([]);
  expect(
    statements.filter((s) => /^(ALTER|DROP|INSERT|UPDATE|DELETE)\b/i.test(s))
  ).toEqual([]);
  expect(statements.length).toBeLessThanOrEqual(9);
  expect(
    await sqlClient.query(
      sql<{
        last_error: string | null;
      }>`SELECT last_error FROM outbox_deliveries WHERE id = 'ratings-0'`
    )
  ).toEqual([{ last_error: null }]);
  await expect(
    sqlClient.run(
      sql`INSERT INTO outbox_deliveries (id, event_id, consumer_id) VALUES ('dupe', 'event-0', 'ratings')`
    )
  ).rejects.toThrow(/duplicate key|unique constraint/i);
  expect(await resultDigest(sqlClient)).toBe(digest);
  const [abandoned] = await claimOne(sqlClient, Date.parse(STAMP));
  if (!abandoned)
    throw new Error('no pending delivery on the recovered server');
  return { abandoned, digest: await resultDigest(sqlClient) };
}

function claimOne(client: SqlClient, at: number) {
  return leaseDueDeliveries(client, {
    consumerIds: ['ratings'],
    eventIds: ['event-4'],
    limit: 1,
    clock: { now: () => at },
  });
}

async function resumeAfterCrash(client: SqlClient, stale: ClaimRow) {
  const deadline = Date.parse(STAMP) + OUTBOX_DELIVERY_LEASE_MS;
  const clock = { now: () => deadline };
  expect(await claimOne(client, deadline - 1)).toEqual([]);
  const [current] = await claimOne(client, deadline);
  if (!current) throw new Error('expired delivery was never reclaimed');
  expect(current.id).toBe(stale.id);
  expect(current.event?.payload).toEqual({
    id: 'game-4',
    score: 1,
    players: ['Zoë', '棋手'],
    moves: ['e4', 'e5', '♘f3'],
  });
  expect(await completeHeldClaim(client, stale, clock)).toBe(false);
  expect(await completeHeldClaim(client, current, clock)).toBe(true);
  expect(await completeHeldClaim(client, current, clock)).toBe(false);
  expect(await claimOne(client, deadline + OUTBOX_DELIVERY_LEASE_MS)).toEqual(
    []
  );
}

async function concurrentConsumers(client: SqlClient, statements: string[]) {
  const scope = {
    clock: { now: () => Date.parse(STAMP) },
    limit: 12,
    consumerIds: CONSUMERS,
  };
  statements.length = 0;
  const deliveries = (
    await Promise.all(
      Array.from({ length: 4 }, () => leaseDueDeliveries(client, scope))
    )
  ).flat();
  const ids = deliveries.map((row) => row.id);
  expect(ids.length).toBeGreaterThanOrEqual(scope.limit);
  expect(ids.length).toBeLessThanOrEqual(4 * scope.limit);
  expect(new Set(ids).size).toBe(ids.length);
  expect(deliveries.every((row) => row.event?.id === row.event_id)).toBe(true);
  expect(
    statements.filter((s) => /^UPDATE outbox_deliveries/i.test(s))
  ).toHaveLength(4);
  expect(statements.filter((s) => /FROM outbox_events/i.test(s))).toHaveLength(
    4
  );
}

async function temporaryStore() {
  const path = await mkdtemp(join(tmpdir(), 'schema-restore-'));
  const snapshot = join(path, 'database.pgmm');
  return {
    path,
    snapshot,
    async [Symbol.asyncDispose]() {
      await wallNodeFs().rm(snapshot, { force: true });
      await rmdir(path);
    },
  };
}

test('a disk backup restores the outbox, release order and indexes after a failed expansion', async () => {
  const fs = wallNodeFs();
  await using live = await temporaryStore();
  await using archive = await temporaryStore();
  const digest = await checkpoint(live.path);
  await fs.writeFile(archive.snapshot, await fs.readFile(live.snapshot));
  await interruptedMigration(live.path, digest);
  await fs.rm(live.snapshot);
  const bytes = await fs.readFile(archive.snapshot);
  expect(() => openEmulatesDatabase(bytes.slice(0, 16))).toThrow();
  await using recovered = await temporaryStore();
  await fs.writeFile(recovered.snapshot, bytes);
  const checkpointed = await verifyRestored(recovered.path, digest);
  await using restarted = await openStore(recovered.path);
  await reconcilePostgres(restarted.deps);
  expect(await resultDigest(restarted.sqlClient)).toBe(checkpointed.digest);
  await resumeAfterCrash(restarted.sqlClient, checkpointed.abandoned);
  await concurrentConsumers(restarted.sqlClient, restarted.statements);
}, 120_000);
