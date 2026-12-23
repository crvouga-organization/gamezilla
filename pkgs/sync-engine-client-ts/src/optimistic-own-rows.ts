import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { SQL_BATCH_LIMIT } from '@pkgs/sql-client-root-shared-ts/statements';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { bulk, ident, join } from '@pkgs/sql-root-shared-ts/sql';

import { FRAMEWORK_TABLE_NAMES } from '@pkgs/sync-engine-shared-ts/framework-server-ddl';
import { buildPushAppliedUpsertStatement } from '@pkgs/sync-engine-shared-ts/push-applied';
import {
  optimisticPeerRowId,
  SYNC_ENGINE_OPTIMISTIC_PEER_ROWS,
} from '@pkgs/sync-engine-shared-ts/tables';
import type {
  MutationBatchResponse,
  MutationVerdict as UploadVerdict,
} from '@pkgs/sync-engine-shared-ts/v2';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import {
  createAckPeerEmptyProbe,
  markOptimisticPeerRowsPresent,
} from './optimistic-peer-rows';

const FRAMEWORK_TABLE_SET: ReadonlySet<string> = new Set(FRAMEWORK_TABLE_NAMES);
const MAX_SQLITE_VARS = 999;
const DELETE_CHUNK_SIZE = 200;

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
  statements.push(
    ...buildMarkDeletedStatements(
      result.verdicts.map((v) => v.mutationId),
      nowIso
    )
  );
  if (result.topicPushSeqs !== undefined) {
    for (const [topic, pushSeq] of Object.entries(result.topicPushSeqs)) {
      const stmt = buildPushAppliedUpsertStatement(topic, pushSeq, nowIso);
      if (stmt !== null) statements.push(stmt);
    }
  }
  return statements;
}

export async function runPipelinedAckStatements(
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

export async function commitUploadAckWithPeerCheck<T>(args: {
  readonly db: SqlClient;
  readonly clearIds: readonly string[];
  readonly statements: readonly Sql<unknown>[];
  readonly readInTx: (tx: SqlClient) => Promise<T>;
}): Promise<T> {
  const probe = createAckPeerEmptyProbe(args.db, args.clearIds);
  const output = await args.db.transaction(async (tx) => {
    const [readResult] = await Promise.all([
      args.readInTx(tx),
      probe.read(tx),
      runPipelinedAckStatements(tx, args.statements),
    ]);
    return readResult;
  });
  probe.commit();
  return output;
}
