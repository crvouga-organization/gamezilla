import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import { SQL_BATCH_LIMIT } from '@platform/sql-client-shared/statements';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { bulk, ident, join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';

import { FRAMEWORK_TABLE_NAMES } from '@platform/sync-engine-shared/framework-server-ddl';
import {
  optimisticPeerRowId,
  SYNC_ENGINE_OPTIMISTIC_PEER_ROWS,
} from '@platform/sync-engine-shared/tables';
import type {
  MutationBatchResponse,
  MutationVerdict as UploadVerdict,
} from '@platform/sync-engine-shared/v2';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import {
  createAckPeerEmptyProbe,
  markOptimisticPeerRowsPresent,
} from './optimistic-peer-rows';
import { forgetBookmarks } from './scope-progress';

const FRAMEWORK_TABLE_SET: ReadonlySet<string> = new Set(FRAMEWORK_TABLE_NAMES);
const MAX_SQLITE_VARS = 999;
const DELETE_CHUNK_SIZE = 200;

function assertTableName(table: string): void {
  assert.ok(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table), `bad table: ${table}`);
}

type OwnRow = {
  readonly table: string;
  readonly id: string;
  readonly mutationId: string;
};

function storeOwnRows(rows: readonly OwnRow[], nowIso: string): Sql<unknown> {
  return sql`
    INSERT INTO ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)} (
      id, table_name, row_id, mutation_id,
      created_at, updated_at, deleted_at
    )
    VALUES ${bulk(
      rows.map(({ table, id, mutationId }) => [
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
  `;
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
      const rows = chunk.map((id) => ({ table, id, mutationId }));
      statements.push(storeOwnRows(rows, nowIso));
    }
  }
  return statements;
}

export type ReplayedChange = {
  readonly id: string;
  readonly capture: WriteCaptureSnapshot;
};

export async function storeReplayedRows(
  tx: SqlClient,
  replayed: readonly ReplayedChange[],
  nowIso: string
): Promise<void> {
  const lastWriters = new Map<string, OwnRow>();
  for (const { id: mutationId, capture } of replayed) {
    for (const [table, ids] of Object.entries(capture.ids)) {
      if (FRAMEWORK_TABLE_SET.has(table)) continue;
      assertTableName(table);
      for (const id of ids)
        lastWriters.set(optimisticPeerRowId(table, id), {
          table,
          id,
          mutationId,
        });
    }
  }
  if (lastWriters.size === 0) return;
  markOptimisticPeerRowsPresent(tx);
  const marks = ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS);
  const rowsPerWrite = Math.floor(MAX_SQLITE_VARS / 7);
  await runSqlChunks([...lastWriters.values()], rowsPerWrite, async (rows) => {
    await tx.run(sql`
      ${storeOwnRows(rows, nowIso)}
      WHERE ${marks}.mutation_id IS NOT excluded.mutation_id
    `);
  });
}

function buildClearOptimisticRowsStatements(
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

function buildStoreRejectionStatement(
  clientId: string,
  verdict: Extract<UploadVerdict, { status: 'rejected' }>,
  createdAt: string
): Sql<unknown> {
  const rejectionId = `local:${verdict.mutationId}`;
  return sql`
    INSERT INTO sync_engine_write_rejections (
      id, mutation_id, client_id, code, message, meta,
      created_at, updated_at, deleted_at, acknowledged
    )
    VALUES (
      ${rejectionId},
      ${verdict.mutationId},
      ${clientId},
      ${verdict.code},
      ${verdict.message},
      ${verdict.meta === undefined ? null : JSON.stringify(verdict.meta)},
      ${createdAt},
      ${createdAt},
      ${null},
      ${0}
    )
    ON CONFLICT (id) DO UPDATE SET
      code = excluded.code,
      message = excluded.message,
      meta = excluded.meta,
      updated_at = excluded.updated_at,
      deleted_at = NULL
  `;
}

function buildMarkDeletedStatements(
  ids: readonly string[],
  nowIso: string
): readonly Sql<unknown>[] {
  if (ids.length === 0) return [];
  const statements: Sql<unknown>[] = [];
  const chunkCount = Math.ceil(ids.length / DELETE_CHUNK_SIZE);
  for (let index = 0; index < chunkCount; index += 1) {
    const chunk = ids.slice(
      index * DELETE_CHUNK_SIZE,
      (index + 1) * DELETE_CHUNK_SIZE
    );
    statements.push(
      sql`
        DELETE FROM sync_engine_stopped_retries
        WHERE sync_engine_stopped_retries.id IN (${join(chunk.map((id) => sql`${id}`))})
      `,
      sql`
        UPDATE sync_engine_mutations
        SET deleted_at = ${nowIso}, updated_at = ${nowIso}
        WHERE id IN (${join(chunk.map((id) => sql`${id}`))})
          AND deleted_at IS NULL
      `
    );
  }
  return statements;
}

function refusedWithoutKeptRows(
  verdict: UploadVerdict,
  clearIds: readonly string[]
): boolean {
  return (
    verdict.status === 'rejected' && !clearIds.includes(verdict.mutationId)
  );
}

export function buildUploadAckStatements(args: {
  readonly clientId: string;
  readonly clearIds: readonly string[];
  readonly result: MutationBatchResponse;
  readonly nowIso: string;
}): readonly Sql<unknown>[] {
  const { clientId, clearIds, result, nowIso } = args;
  const statements: Sql<unknown>[] = [
    ...buildClearOptimisticRowsStatements(clearIds, nowIso),
  ];
  for (const verdict of result.verdicts) {
    if (verdict.status === 'rejected') {
      statements.push(buildStoreRejectionStatement(clientId, verdict, nowIso));
    }
  }
  if (result.verdicts.some((v) => refusedWithoutKeptRows(v, clearIds))) {
    statements.push(forgetBookmarks());
  }
  statements.push(
    ...buildMarkDeletedStatements(
      result.verdicts.map((v) => v.mutationId),
      nowIso
    )
  );
  return statements;
}

async function runPipelinedAckStatements(
  tx: SqlClient,
  statements: readonly Sql<unknown>[]
): Promise<void> {
  if (statements.length === 0) {
    schedulePipelinedCommit(tx);
    return;
  }
  if (statements.length > 1 && tx.runBatch !== undefined) {
    const pending: Promise<unknown>[] = [];
    const chunkCount = Math.ceil(statements.length / SQL_BATCH_LIMIT);
    for (let index = 0; index < chunkCount; index += 1) {
      pending.push(
        tx.runBatch(
          statements.slice(
            index * SQL_BATCH_LIMIT,
            (index + 1) * SQL_BATCH_LIMIT
          )
        )
      );
    }
    schedulePipelinedCommit(tx);
    await Promise.all(pending);
    return;
  }
  const pending = statements.map((statement) => tx.run(statement));
  schedulePipelinedCommit(tx);
  await Promise.all(pending);
}

export async function commitUploadAckWithPeerCheck(args: {
  readonly db: SqlClient;
  readonly clearIds: readonly string[];
  readonly statements: readonly Sql<unknown>[];
  readonly read?: ((tx: SqlClient) => Promise<void>) | undefined;
}): Promise<void> {
  const probe = createAckPeerEmptyProbe(args.db, args.clearIds);
  await args.db.transaction(async (tx) => {
    await Promise.all([
      probe.read(tx),
      args.read?.(tx),
      runPipelinedAckStatements(tx, args.statements),
    ]);
  });
  probe.commit();
}
