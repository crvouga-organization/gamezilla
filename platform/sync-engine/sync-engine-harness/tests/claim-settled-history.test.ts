import { expect, test } from 'bun:test';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  claimDueOperations,
  insertOperation,
} from '@pkgs/sync-engine-server-ts/operation-store';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';

const NOW_MS = Date.parse('2026-01-01T00:00:00.000Z');
const SETTLED = 1_000;
const CLAIMS = 8;

async function openOperations() {
  const db = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await db.connect();
  await reconcilePostgresSchema(db, syncEngineServerSchema, db.dbScope, {
    skipAdvisoryLock: true,
  });
  return db;
}

// regression: operation-claim-slows-with-settled-history
test('claiming keeps serial order and finishes in time after a thousand settled operations', async () => {
  const db = await openOperations();
  let made = 0;
  const createId = (): string => `op-${String(made++).padStart(5, '0')}`;
  const accept = (
    tx: Parameters<typeof insertOperation>[0],
    mutationId: string,
    serialKey: string
  ) =>
    insertOperation(tx, createId, {
      mutationId,
      name: 'changePlan',
      identity: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'phone',
        isAnon: false,
        clientId: 'client',
      },
      args: '{}',
      argsHash: 'hash',
      serialKey,
      acceptedAtMs: NOW_MS - 1_000,
      expiresAtMs: NOW_MS + 1_000_000,
    });
  await db.transaction(async (tx) => {
    for (let i = 0; i < SETTLED; i += 1)
      await accept(tx, `settled-${String(i)}`, 'billing');
    await tx.run(sql`UPDATE sync_engine_operations SET status = 'succeeded'`);
    await accept(tx, 'first', 'billing');
    await accept(tx, 'second', 'billing');
    await accept(tx, 'other', 'profile');
  });

  const claimed: string[] = [];
  for (let i = 0; i < CLAIMS; i += 1) {
    const rows = await claimDueOperations(db, {
      nowMs: NOW_MS,
      token: `worker-${String(i)}`,
      leaseMs: 60_000,
      limit: 10,
    });
    claimed.push(...rows.map((row) => row.mutation_id));
  }
  await db.disconnect();

  expect(claimed.sort()).toEqual(['first', 'other']);
}, 10_000);

test('claiming due operations is one statement with no transaction around it', async () => {
  const db = await openOperations();
  const sent: string[] = [];
  await claimDueOperations(
    {
      query: (query) => {
        sent.push(query.sql.trimStart().split(/\s+/, 1)[0] ?? '');
        return db.query(query);
      },
    },
    { nowMs: NOW_MS, token: 'worker', leaseMs: 60_000, limit: 10 }
  );
  await db.disconnect();

  expect(sent).toEqual(['UPDATE']);
}, 10_000);
