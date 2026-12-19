import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationVerdict } from '@pkgs/sync-engine-shared-ts/v2';
import type { MutationUploadQueueOptions } from './mutation-upload-queue';

export async function storeRejection(
  tx: SqlClient,
  clientId: string,
  verdict: Extract<MutationVerdict, { status: 'rejected' }> & {
    acknowledged?: boolean;
  },
  createdAt: string
): Promise<void> {
  const rejectionId = `local:${verdict.mutationId}`;
  await tx.run(sql`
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
      ${verdict.acknowledged ? 1 : 0}
    )
    ON CONFLICT (id) DO UPDATE SET
      code = excluded.code,
      message = excluded.message,
      meta = excluded.meta,
      updated_at = excluded.updated_at,
      deleted_at = NULL
  `);
}

export async function withdrawRetry(
  options: Pick<MutationUploadQueueOptions, 'clientId' | 'bus' | 'db'>,
  id: string,
  now: string
): Promise<void> {
  const client = options.clientId();
  const withdrawn = await options.db.transaction(async (tx) => {
    const result = await tx.run(sql`
        UPDATE sync_engine_mutations SET deleted_at = ${now}, updated_at = ${now}
        WHERE id = ${id} AND client_id = ${client} AND deleted_at IS NULL
          AND optimistic_writes = 0
      `);
    if (result.changes === 0) return false;
    await storeRejection(
      tx,
      client,
      {
        mutationId: id,
        status: 'rejected',
        code: 'RETRY_WITHDRAWN',
        acknowledged: true,
        message: 'Retry cancelled.',
      },
      now
    );
    return true;
  });
  if (withdrawn)
    options.bus.emit(['sync_engine_mutations', 'sync_engine_write_rejections']);
}
