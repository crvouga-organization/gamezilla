import sql from '@platform/sql-shared/sql';
import type { SyncEngineApi } from '@platform/sync-engine-client/sync-engine-context';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import {
  createSpaceMutation,
  startSpaceMutation,
} from '@product/spaces-shared/start-space-mutation';

export async function spaceMembershipUploadPending(
  db: Pick<SyncEngineApi['db'], 'query'>,
  spaceId: string
): Promise<boolean> {
  const rows = await db.query(sql<{ readonly id: string }>`
    SELECT id FROM sync_engine_mutations
    WHERE deleted_at IS NULL
      AND name IN (${startSpaceMutation.name}, ${createSpaceMutation.name}, ${joinSpaceMutation.name})
      AND json_extract(args, ${'$.spaceId'}) = ${spaceId}
    ORDER BY id
    LIMIT 1
  `);
  return rows.length > 0;
}
