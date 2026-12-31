import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  decidePrivacyAccess,
  decidePrivacyExportOwner,
} from '@product/permissions-shared/privacy-permission';
import { decideInQuery } from '@product/permissions-shared/query-permission';
import * as z from 'zod';

export const downloadPersonalDataExport = defineQuery({
  hydrates: ['profile_account_privacy'],
  name: 'downloadPersonalDataExport',
  params: z.object({ accountId: z.string().min(1) }),
  sampleParams: { accountId: 'account' },
  authorize: async (ctx, { accountId }) => {
    const decision = decidePrivacyAccess(
      await decideInQuery(ctx, PERMISSION.profileExportData),
      {
        connected: true,
        authenticatedAtMs: ctx.env.authenticatedAtMs ?? null,
        nowMs: ctx.env.now().getTime(),
      }
    );
    return decidePrivacyExportOwner(decision, ctx.env.actorId, accountId)
      .allowed;
  },
  async run(ctx, { accountId }) {
    const cutoff = new Date(
      ctx.env.now().getTime() - 7 * 86_400_000
    ).toISOString();
    return {
      profile_account_privacy: await ctx.db.query(sql`
      SELECT * FROM profile_account_privacy
      WHERE owner_id = ${accountId} AND deletion_at IS NULL AND export_status = ${'Ready'} AND ready_at > ${cutoff}
      ORDER BY id
    `),
    };
  },
});
