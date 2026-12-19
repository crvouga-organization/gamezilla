import { contentRulesIn } from '@libs/moderation-shared-ts/mutation-content';
import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import type { ReportRow } from './report-queue-query';
import { removeItem } from './report-removal';

export const reviewReport = defineMutation({
  name: 'reviewReport',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z
    .object({
      reportId: z.string().min(1),
      reviewKey: z.string().min(1),
      decision: z.enum(['dismiss', 'remove', 'restrict']),
    })
    .strict(),
  async run(ctx, { reportId, reviewKey, decision }) {
    const { env, tx } = ctx;
    if (!env.serverNow) return;
    await requireInMutation(ctx, PERMISSION.adminAccess);
    const now = env.serverNow().toISOString();
    const rows = await tx.query(
      sql<ReportRow>`SELECT id,review_key,reason,target_kind,subject_id,target_id,evidence,detail FROM friends_reports WHERE id=${reportId} AND review_key=${reviewKey} AND decision IS NULL`
    );
    const row = rows[0];
    if (!row)
      throw new MutationError('REPORT_STALE', 'Refresh the report queue.');
    const outcome = await tx.run(
      sql`UPDATE friends_reports SET decision=${decision},reviewed_at=${now},evidence=NULL,detail=NULL WHERE id=${reportId} AND review_key=${reviewKey} AND decision IS NULL`
    );
    if (outcome.changes !== 1)
      throw new MutationError('REPORT_STALE', 'Refresh the report queue.');
    if (decision === 'remove') {
      await removeItem(tx, row, now, contentRulesIn(env));
    }
  },
});
