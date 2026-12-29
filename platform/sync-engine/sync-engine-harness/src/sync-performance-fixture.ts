import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { applyFullMerge } from '@platform/sync-engine-client/merge';
import { setNote } from '@platform/sync-engine-harness/mutations';
import { exampleAppSchema } from '@platform/sync-engine-harness/schema';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { requiredValue } from './required-value';

type FixtureEnv = {
  readonly actorId: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly isAnon: boolean;
  readonly now: () => Date;
  readonly createId: () => string;
};

function createFixtureEnv(): FixtureEnv {
  let id = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++id).toString(16).padStart(12, '0')}`;
  return {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device',
    isAnon: false,
    now: () => new Date('2026-10-30T00:00:00Z'),
    createId,
  };
}

async function queuePendingWrites(
  db: SqlClientImplBunSqlite,
  env: FixtureEnv,
  registry: Record<string, typeof setNote>
): Promise<void> {
  const client = createMutationClient({
    db,
    env,
    registry,
    createId: env.createId,
    ids: { clientId: 'device' },
    connectivity: { isOnline: () => false },
  });
  for (let i = 0; i < 100; i++) {
    const result = await client.mutate(setNote, {
      id: `note-${i}`,
      body: 'pending',
    });
    if (!result.ok)
      throw new Error('Performance fixture could not queue a write');
  }
}

function buildNoteRows(now: () => Date) {
  return Array.from({ length: 1000 }, (_, i) => ({
    id: `note-${i}`,
    title: '',
    body: 'x'.repeat(800),
    owner_id: 'alice',
    folder_id: null,
    space_id: null,
    created_at: now().toISOString(),
    updated_at: now().toISOString(),
    deleted_at: null,
  }));
}

function padLastNote(rows: ReturnType<typeof buildNoteRows>): void {
  const tables = { notes: rows };
  const padding =
    1024 * 1024 - new TextEncoder().encode(JSON.stringify(tables)).length;
  if (padding < 0)
    throw new Error('Performance fixture exceeds its byte budget');
  requiredValue(rows[999], 'last performance note row').body += 'x'.repeat(
    padding
  );
}

export async function openPerformanceFixture() {
  const db = SqlClientImplBunSqlite.openMemory();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(db, exampleAppSchema);
  const env = createFixtureEnv();
  const registry = { [setNote.name]: setNote };
  await queuePendingWrites(db, env, registry);
  const rows = buildNoteRows(env.now);
  padLastNote(rows);
  const tables = { notes: rows };
  const deps = {
    db,
    env,
    registry,
    bus: createTableChangeBus(),
    clientId: 'device',
  };
  let checkpoint = 0;
  return {
    db,
    tables,
    hash: () => hashQueryTables(tables),
    merge: () =>
      applyFullMerge(deps, {
        tables,
        scopeHash: 'benchmark',
        checkpoint: String(++checkpoint).padStart(20, '0'),
        hash: hashQueryTables(tables),
      }),
  };
}
