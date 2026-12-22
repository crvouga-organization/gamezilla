import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { SQL_BATCH_LIMIT } from '@pkgs/sql-client-root-shared-ts/statements';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { buildPushAppliedUpsertStatement } from '@pkgs/sync-engine-shared-ts/push-applied';
import type {
  MutationBatchResponse,
  MutationVerdict as UploadVerdict,
} from '@pkgs/sync-engine-shared-ts/v2';
import { buildClearOptimisticRowsStatements } from './optimistic-own-rows';

const DELETE_CHUNK_SIZE = 200;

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
