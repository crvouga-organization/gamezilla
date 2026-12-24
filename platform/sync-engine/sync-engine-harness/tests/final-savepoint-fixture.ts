import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { pendingNote } from '@platform/sync-engine-harness/mutations';
import { exampleAppSchema } from '@platform/sync-engine-harness/schema';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import type { MutationRow } from '@platform/sync-engine-server/replay-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { observeFinalSavepointSql } from './final-savepoint-sql';

export const NOW = 1700000000000;
export const AUTH = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: 'alice',
  isAnon: false,
};

export function noteRow(body: string, seq: number): MutationRow {
  return {
    id: `change-${seq}`,
    name: pendingNote.name,
    args: JSON.stringify({ id: `note-${seq}`, body }),
    clientId: 'phone',
    seq,
    createdAt: new Date(NOW).toISOString(),
    originTraceparent: null,
  };
}

type SavepointRaw = SqlClientImplBunSqlite | SqlClientImplEmulatesPostgres;
type SyncApp = ReturnType<typeof createSyncApp>;

const BatchVerdictsBody = z.object({
  verdicts: z.array(z.object({ status: z.string() })),
});

export async function readBatchVerdicts(response: Response) {
  return BatchVerdictsBody.parse(await response.json());
}

async function openSavepointRaw(
  driver: 'sqlite' | 'postgres'
): Promise<SavepointRaw> {
  const raw: SavepointRaw =
    driver === 'sqlite'
      ? SqlClientImplBunSqlite.open(':memory:')
      : SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await raw.connect();
  for (const schema of [syncEngineServerSchema, exampleAppSchema]) {
    if (raw instanceof SqlClientImplEmulatesPostgres)
      await reconcilePostgresSchema(raw, schema, raw.dbScope);
    else await reconcileSqliteSchema(raw, schema);
  }
  return raw;
}

function recordingPubSub(publications: unknown[]): PubSub {
  return {
    publish: async (_topic, data) => {
      publications.push(data);
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

function createSavepointApp(db: SqlClient, publications: unknown[]): SyncApp {
  let id = 0;
  return createSyncApp({
    resolveAuth: async () => AUTH,
    getSql: () => db,
    queries: {},
    mutations: mutationRegistry([pendingNote]),
    now: () => NOW,
    createId: () => `id-${++id}`,
    pubsub: recordingPubSub(publications),
    topicMap: { notes: { topics: () => ['user:alice'] } },
  });
}

function sendBatch(app: SyncApp, mutations: readonly MutationRow[]) {
  return app.request('http://test/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ mutations }),
  });
}

function savepointTables(raw: SavepointRaw) {
  return {
    notes: () =>
      raw.query(
        sql<{
          id: string;
          body: string;
        }>`SELECT id, body FROM notes ORDER BY id`
      ),
    markers: () =>
      raw.query(
        sql<{
          mutation_id: string;
          status: string;
        }>`SELECT mutation_id, status FROM sync_engine_mutations_applied ORDER BY mutation_id`
      ),
    rejections: () =>
      raw.query(
        sql<{
          mutation_id: string;
          code: string;
        }>`SELECT mutation_id, code FROM sync_engine_write_rejections ORDER BY mutation_id`
      ),
    observations: () =>
      raw.query(
        sql<{
          mutation_id: string;
        }>`SELECT mutation_id FROM sync_engine_observability_events ORDER BY mutation_id`
      ),
  };
}

export async function openFinalSavepoint(
  driver: 'sqlite' | 'postgres' = 'sqlite'
) {
  const raw = await openSavepointRaw(driver);
  const observed = observeFinalSavepointSql(raw);
  const publications: unknown[] = [];
  const app = createSavepointApp(observed.db, publications);
  app.onError(() => new Response('Transaction failed', { status: 503 }));
  return {
    ...observed,
    publications,
    send: (mutations: readonly MutationRow[]) => sendBatch(app, mutations),
    ...savepointTables(raw),
  };
}
