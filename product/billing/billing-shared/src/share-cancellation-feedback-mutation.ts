import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import {
  CANCELLATION_COMMENT_LIMIT,
  CANCELLATION_REASONS,
} from './cancellation-feedback';

export const cancellationFeedbackArgsSchema = z.object({
  subscriptionId: z.string().min(1),
  reason: z.enum(CANCELLATION_REASONS),
  comment: z.string().max(CANCELLATION_COMMENT_LIMIT),
});

export const shareCancellationFeedbackMutation = defineMutation({
  name: 'shareCancellationFeedback',
  args: cancellationFeedbackArgsSchema,
  async run(ctx, args) {
    const [, [subscription]] = await Promise.all([
      requireInMutation(ctx, PERMISSION.billingManage),
      ctx.tx.query(sql<{ id: string }>`
        SELECT id FROM billing_subscriptions
        WHERE id = ${args.subscriptionId} AND account_id = ${ctx.env.actorId}
          AND deleted_at IS NULL
          AND (cancel_at_period_end = ${true} OR canceled_at IS NOT NULL)
      `),
    ]);
    if (subscription === undefined) {
      throw new MutationError(
        'CANCELLATION_REQUIRED',
        'Feedback is available after canceling your subscription. Your cancellation is unchanged.'
      );
    }
    await ctx.tx.run(sql`
      INSERT INTO billing_cancellation_feedback (id, account_id, subscription_id, reason, comment)
      VALUES (${args.subscriptionId}, ${ctx.env.actorId}, ${args.subscriptionId}, ${args.reason}, ${args.comment})
      ON CONFLICT (id) DO UPDATE SET reason = EXCLUDED.reason, comment = EXCLUDED.comment,
        updated_at = ${ctx.env.now().toISOString()}
      WHERE billing_cancellation_feedback.account_id = ${ctx.env.actorId}
        AND billing_cancellation_feedback.deleted_at IS NULL
    `);
  },
});
