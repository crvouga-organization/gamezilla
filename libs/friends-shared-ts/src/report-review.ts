import { contentRulesIn } from '@libs/moderation-shared-ts/mutation-content';
import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { assignUniqueUsernameIfEmpty } from '@libs/profile-shared-ts/assign-unique-username';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  type MutationDb,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MAX_RESULT_BYTES } from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';
import { reportReason } from './report-target';

export const reportRow = z.object({
  id: z.string(),
  review_key: z.string(),
  reason: reportReason,
  target_kind: z.enum(['profile', 'space', 'puzzle']),
  subject_id: z.string(),
  target_id: z.string(),
  evidence: z.string().nullable(),
  detail: z.string().nullable(),
});
export type ReportRow = z.infer<typeof reportRow>;
export const reportQueue = defineQuery({
  name: 'reportQueue',
  params: z.object({}),
  sampleParams: {},
  entryChannel: false,
  sources: ['friends_reports', 'client_config'],
  result: z.object({ reports: z.array(reportRow).max(8) }),
  staleAfterMs: 30000,
  maxBytes: MAX_RESULT_BYTES,
});

async function removeItem(tx: MutationDb, row: ReportRow, now: string) {
  const owner = row.subject_id;
  const id = row.target_id;
  if (row.target_kind === 'space') {
    await tx.run(
      sql`UPDATE spaces SET title=NULL WHERE id=${id} AND host_account_id=${owner} AND title=${row.evidence}`
    );
  } else if (row.target_kind === 'puzzle') {
    await tx.run(
      sql`UPDATE puzzle_content_documents SET status='withdrawn' WHERE published_revision_id=${id} AND owner_id=${owner}`
    );
    await tx.run(
      sql`UPDATE puzzle_content_publications SET status='withdrawn' WHERE published_revision_id=${id} AND owner_id=${owner}`
    );
  } else {
    await tx.run(
      sql`UPDATE profile SET username='',username_norm=NULL,avatar_config=NULL,username_changed_at=${now} WHERE id=${owner} AND username=${row.evidence}`
    );
  }
}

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
      await removeItem(tx, row, now);
      if (row.target_kind === 'profile')
        await assignUniqueUsernameIfEmpty(
          tx,
          row.subject_id,
          contentRulesIn(env)
        );
    }
  },
});
