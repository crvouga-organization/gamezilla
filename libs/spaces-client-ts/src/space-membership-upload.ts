import { joinSpaceMutation } from '@libs/spaces-shared-ts/join-space-mutation';
import {
  createSpaceMutation,
  startSpaceMutation,
} from '@libs/spaces-shared-ts/start-space-mutation';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { SyncEngineApi } from '@pkgs/sync-engine-client-ts/sync-engine-context';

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
