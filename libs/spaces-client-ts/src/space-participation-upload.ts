import { joinSpaceMutation } from '@libs/spaces-shared-ts/join-space-mutation';
import {
  createSpaceMutation,
  startSpaceMutation,
} from '@libs/spaces-shared-ts/start-space-mutation';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';

export function spaceIdFromArgs(args: string): string | null {
  try {
    const parsed: unknown = JSON.parse(args);
    if (typeof parsed !== 'object' || parsed === null || !('spaceId' in parsed))
      return null;
    const id = parsed.spaceId;
    return typeof id === 'string' && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Whether this device's way into the space has yet to reach the server. */
export async function spaceParticipationAwaitsUpload(
  db: Pick<SyncEngine['db'], 'query'>,
  spaceId: string
): Promise<boolean> {
  const rows = await db.query<{ args: string }>(sql`
    SELECT m.args AS args
    FROM sync_engine_mutations AS m
    LEFT JOIN sync_engine_write_rejections AS r
      ON r.mutation_id = m.id AND r.deleted_at IS NULL
    WHERE m.deleted_at IS NULL
      AND r.mutation_id IS NULL
      AND m.name IN (${startSpaceMutation.name}, ${createSpaceMutation.name}, ${joinSpaceMutation.name})
  `);
  return rows.some((row) => spaceIdFromArgs(row.args) === spaceId);
}
