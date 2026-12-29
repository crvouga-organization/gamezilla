import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { MutationRequestItem } from '@platform/sync-engine-shared/v2';

export type StoredMutation = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly client_id: string;
  readonly queue_id?: string;
  readonly seq: number;
  readonly created_at: string;
  readonly origin_traceparent: string | null;
  readonly origin_session_id: string | null;
  readonly origin_build_sha: string | null;
  readonly waits_until?: string | null;
};

export function toWireRow(row: StoredMutation): MutationRequestItem {
  return {
    id: row.id,
    name: row.name,
    args: row.args,
    clientId: row.client_id,
    ...(row.queue_id === undefined ? {} : { queueId: row.queue_id }),
    seq: row.seq,
    createdAt: row.created_at,
    originTraceparent: row.origin_traceparent,
    ...(row.origin_session_id === null || row.origin_build_sha === null
      ? {}
      : {
          correlation: {
            sessionId: row.origin_session_id,
            buildSha: row.origin_build_sha,
          },
        }),
  };
}

async function readQueueId(db: SqlClient, clientId: string): Promise<string> {
  const rows = await db.query(sql<{ id: string }>`
    SELECT id FROM sync_engine_mutations
    WHERE client_id = ${clientId}
    ORDER BY seq ASC, id ASC
    LIMIT 1
  `);
  return present(rows[0], 'the first change of a queue with pending changes')
    .id;
}

export async function readPending(
  db: SqlClient,
  clientId: string,
  limit: number
): Promise<readonly StoredMutation[]> {
  const rows = await db.query(sql<StoredMutation>`
    SELECT id, name, args, client_id, seq, created_at, origin_traceparent,
      origin_session_id, origin_build_sha, waits_until
    FROM sync_engine_mutations
    WHERE client_id = ${clientId}
      AND deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM sync_engine_staged_mutation_blobs l
        JOIN sync_engine_staged_blobs b ON b.blob_id = l.blob_id
        WHERE l.mutation_id = sync_engine_mutations.id AND b.state <> ${'ready'}
      )
    ORDER BY seq ASC, id ASC
    LIMIT ${limit}
  `);
  for (const row of rows) {
    assert.ok(row.id.length > 0, 'sync_engine_mutations id must be non-empty');
    assert.ok(row.seq > 0, 'sync_engine_mutations seq must be positive');
  }
  if (rows.length === 0) return rows;
  const queueId = await readQueueId(db, clientId);
  return rows.map((row) => ({ ...row, queue_id: queueId }));
}

export async function readPendingNames(
  db: SqlClient,
  clientId: string
): Promise<readonly string[]> {
  const rows = await db.query(sql<{ readonly name: string }>`
    SELECT DISTINCT name FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY name ASC
  `);
  return rows.map((row) => row.name);
}
