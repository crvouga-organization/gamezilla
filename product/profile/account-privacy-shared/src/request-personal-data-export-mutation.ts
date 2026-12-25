import { Outbox } from '@platform/outbox-shared/outbox';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { prepareExport } from './messages';
import {
  EXPORT_READY_WITHIN_MS,
  schedulePrivacyRequestDue,
} from './privacy-deadlines';

export const requestPersonalDataExportMutation = defineMutation({
  name: 'requestPersonalDataExport',
  args: z.object({}),
  requiresOnline: true,
  pendingUx: 'pending',
  async run(ctx) {
    await requireInMutation(ctx, PERMISSION.profileExportData);
    const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
    const now = new Date(nowMs).toISOString();
    await ctx.tx.run(sql`
      INSERT INTO profile_account_privacy (id, owner_id, export_status, requested_at, export_detail, export_summary)
      VALUES (${ctx.env.actorId}, ${ctx.env.actorId}, ${'Preparing'}, ${now}, ${null}, ${null})
      ON CONFLICT (owner_id) DO UPDATE SET export_status = ${'Preparing'}, requested_at = ${now}, ready_at = ${null}, export_detail = ${null}, export_summary = ${null}
    `);
    if (ctx.env.serverNow === undefined) return;
    await Promise.all([
      new Outbox(ctx).send({
        id: ctx.env.createId(),
        message: prepareExport({ accountId: ctx.env.actorId }),
        availableAt: new Date(nowMs + 1_000),
      }),
      schedulePrivacyRequestDue(ctx, {
        accountId: ctx.env.actorId,
        request: 'export',
        deadlineAtMs: nowMs + EXPORT_READY_WITHIN_MS,
      }),
    ]);
  },
});
