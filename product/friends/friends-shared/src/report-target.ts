import sql from '@platform/sql-shared/sql';
import {
  type MutationDb,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import { FRIENDS_NOT_FOUND } from './friends-mutation-codes';

export const reportTarget = z
  .object({
    kind: z.enum(['space', 'puzzle']),
    contentId: z.string().min(1).max(160),
  })
  .strict();
export type ReportTarget = z.infer<typeof reportTarget>;
export const reportReason = z.enum([
  'content',
  'harassment',
  'spam',
  'cheating',
]);
export type ReportReason = z.infer<typeof reportReason>;

export async function reportEvidence(
  tx: MutationDb,
  subject: string,
  target?: ReportTarget
) {
  const id = target?.contentId ?? subject;
  const kind = target?.kind ?? 'profile';
  const row = (
    await tx.query(
      kind === 'space'
        ? sql<{
            label: string | null;
            detail: string | null;
          }>`SELECT title AS label, NULL AS detail FROM spaces WHERE id=${id} AND host_account_id=${subject} AND deleted_at IS NULL`
        : kind === 'puzzle'
          ? sql<{
              label: string | null;
              detail: string | null;
            }>`SELECT r.title AS label, r.description AS detail FROM puzzle_content_revisions AS r JOIN puzzle_content_publications AS p ON p.published_revision_id=r.id AND p.id=r.document_id WHERE r.id=${id} AND r.owner_id=${subject} AND p.owner_id=${subject} AND p.status='published' AND p.deleted_at IS NULL AND r.deleted_at IS NULL`
          : sql<{
              label: string | null;
              detail: string | null;
            }>`SELECT username AS label, NULL AS detail FROM profile WHERE id=${subject} AND deleted_at IS NULL`
    )
  )[0];
  if (!row)
    throw new MutationError(FRIENDS_NOT_FOUND, 'Reported item unavailable.');
  return { kind, id, label: row.label, detail: row.detail } as const;
}
