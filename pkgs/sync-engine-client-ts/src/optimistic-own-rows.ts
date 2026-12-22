import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { runSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { bulk, ident, join } from '@pkgs/sql-root-shared-ts/sql';

import { FRAMEWORK_TABLE_NAMES } from '@pkgs/sync-engine-shared-ts/framework-server-ddl';
import {
  optimisticPeerRowId,
  SYNC_ENGINE_OPTIMISTIC_PEER_ROWS,
} from '@pkgs/sync-engine-shared-ts/tables';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import { markOptimisticPeerRowsPresent } from './optimistic-peer-rows';

const FRAMEWORK_TABLE_SET: ReadonlySet<string> = new Set(FRAMEWORK_TABLE_NAMES);
const MAX_SQLITE_VARS = 999;

function assertTableName(table: string): void {
  assert.ok(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table), `bad table: ${table}`);
}

export function buildOptimisticOwnRowStatements(
  tx: SqlClient,
  mutationId: string,
  capture: WriteCaptureSnapshot,
  nowIso: string
): readonly Sql<unknown>[] {
  const statements: Sql<unknown>[] = [];
  for (const [table, ids] of Object.entries(capture.ids)) {
    if (FRAMEWORK_TABLE_SET.has(table)) continue;
    assertTableName(table);
    const unique = [...new Set(ids.filter((id) => id.length > 0))];
    if (unique.length === 0) continue;
    markOptimisticPeerRowsPresent(tx);
    const maxRows = Math.max(2, Math.floor(MAX_SQLITE_VARS / 7));
    assert.positiveInteger(
      maxRows,
      'optimistic row chunk size must be positive'
    );
    const chunkCount = Math.ceil(unique.length / maxRows);
    for (let index = 0; index < chunkCount; index += 1) {
      const chunk = unique.slice(index * maxRows, (index + 1) * maxRows);
      statements.push(sql`
        INSERT INTO ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)} (
          id, table_name, row_id, mutation_id,
          created_at, updated_at, deleted_at
        )
        VALUES ${bulk(
          chunk.map((id) => [
            optimisticPeerRowId(table, id),
            table,
            id,
            mutationId,
            nowIso,
            nowIso,
            null,
          ])
        )}
        ON CONFLICT (table_name, row_id) DO UPDATE SET
          mutation_id = excluded.mutation_id,
          updated_at = excluded.updated_at,
          deleted_at = NULL
      `);
    }
  }
  return statements;
}

export async function recordOptimisticOwnRows(
  tx: SqlClient,
  mutationId: string,
  capture: WriteCaptureSnapshot,
  nowIso: string
): Promise<void> {
  await runSqlStatements(
    tx,
    buildOptimisticOwnRowStatements(tx, mutationId, capture, nowIso)
  );
}

export function buildClearOptimisticRowsStatements(
  mutationIds: readonly string[],
  nowIso: string
): readonly Sql<unknown>[] {
  if (mutationIds.length === 0) return [];
  const statements: Sql<unknown>[] = [];
  const chunkSize = Math.max(2, MAX_SQLITE_VARS - 2);
  assert.positiveInteger(
    chunkSize,
    'optimistic row clear chunk size must be positive'
  );
  const chunkCount = Math.ceil(mutationIds.length / chunkSize);
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = mutationIds.slice(index * chunkSize, (index + 1) * chunkSize);
    statements.push(sql`
      UPDATE ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
      SET deleted_at = ${nowIso}, updated_at = ${nowIso}
      WHERE mutation_id IN (${join(chunk.map((id) => sql`${id}`))})
        AND deleted_at IS NULL
    `);
  }
  return statements;
}

export async function clearOptimisticRowsForMutation(
  tx: SqlClient,
  mutationId: string,
  nowIso: string
): Promise<void> {
  await tx.run(sql`
    UPDATE ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    SET deleted_at = ${nowIso}, updated_at = ${nowIso}
    WHERE mutation_id = ${mutationId}
      AND deleted_at IS NULL
  `);
}
