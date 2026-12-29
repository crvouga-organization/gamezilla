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

export async function readPending(
  db: SqlClient,
  clientId: string,
  limit: number
): Promise<readonly StoredMutation[]> {
  const rows = await db.query(sql<StoredMutation>`
    WITH head AS (
      SELECT id FROM sync_engine_mutations
      WHERE client_id = ${clientId}
      ORDER BY seq ASC, id ASC
      LIMIT 1
    )
    SELECT waiting.id, waiting.name, waiting.args, waiting.client_id,
      waiting.seq, waiting.created_at, waiting.origin_traceparent,
      waiting.origin_session_id, waiting.origin_build_sha,
      waiting.waits_until, head.id AS queue_id
    FROM head
    JOIN sync_engine_mutations AS waiting ON waiting.client_id = ${clientId}
    WHERE waiting.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM sync_engine_staged_mutation_blobs l
        JOIN sync_engine_staged_blobs b ON b.blob_id = l.blob_id
        WHERE l.mutation_id = waiting.id AND b.state <> ${'ready'}
      )
    ORDER BY waiting.seq ASC, waiting.id ASC
    LIMIT ${limit}
  `);
  for (const row of rows) {
    assert.ok(row.id.length > 0, 'sync_engine_mutations id must be non-empty');
    assert.ok(row.seq > 0, 'sync_engine_mutations seq must be positive');
  }
  return rows;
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
