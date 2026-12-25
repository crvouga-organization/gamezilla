import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { openHarnessSqliteServer } from '@platform/sync-engine-harness/open-harness-sqlite';
import { exampleQueryRegistry } from '@platform/sync-engine-harness/registries';
import { requiredValue } from '@platform/sync-engine-harness/required-value';
import { exampleResultRunners } from '@platform/sync-engine-harness/result-runners';
import { exampleAppSchema } from '@platform/sync-engine-harness/schema';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const QUERY_RESPONSE_STATUSES: readonly string[] = [
  'ok',
  'unsupported',
  'retry_later',
  'not_modified',
  'denied',
];

function isQueryResponseWire(value: unknown): value is QueryResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    typeof value.status === 'string' &&
    QUERY_RESPONSE_STATUSES.includes(value.status)
  );
}

const QueryBatchWire = z.object({
  responses: z.array(z.custom<QueryResponse>(isQueryResponseWire)),
});

export async function openPostgresWorld(): Promise<SqlClient> {
  const client = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await client.connect();
  await reconcilePostgresSchema(client, exampleAppSchema, client.dbScope, {
    skipAdvisoryLock: true,
  });
  return client;
}

export async function openSqliteWorld(): Promise<{
  readonly db: SqlClient;
  readonly close: () => Promise<void>;
}> {
  const bundle = await openHarnessSqliteServer(exampleLocalSchema);
  return { db: bundle.sqlClient, close: () => bundle.close() };
}

export type WorldRow = {
  readonly id: string;
  readonly owner: string;
  readonly createdAt: string;
  readonly deletedAt?: string;
};

export async function insertNotes(
  db: SqlClient,
  rows: readonly WorldRow[]
): Promise<void> {
  for (const row of rows)
    await db.run(
      sql`INSERT INTO notes (id, folder_id, title, body, owner_id, created_at, updated_at, deleted_at)
          VALUES (${row.id}, ${null}, ${row.id}, ${'body'}, ${row.owner}, ${row.createdAt}, ${row.createdAt}, ${row.deletedAt ?? null})`
    );
}

export function resultApp(db: SqlClient, actorId: string, nowMs: number) {
  let checkpoint = 0;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId,
      deviceId: 'device',
      accountId: actorId,
      isAnon: false,
    }),
    getSql: () => db,
    queries: exampleQueryRegistry,
    queryRunners: exampleResultRunners,
    mutations: mutationRegistry([]),
    now: () => nowMs,
    createId: () => 'id',
    nextCheckpoint: () => String(++checkpoint),
  });
  return async (
    name: string,
    params: Record<string, unknown> = {}
  ): Promise<QueryResponse> => {
    const res = await app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name, params }] }),
    });
    const body = QueryBatchWire.parse(await res.json());
    return requiredValue(body.responses[0], 'query batch response');
  };
}

export function resultValue(response: QueryResponse): unknown {
  if (response.status !== 'ok' || !('result' in response))
    throw new Error(`expected a result snapshot, got ${response.status}`);
  return response.result.value;
}
