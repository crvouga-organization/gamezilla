import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

export const myCancellationFeedback = defineQuery({
  hydrates: ['billing_cancellation_feedback'],
  name: 'myCancellationFeedback',
  changesWith: 'owner',
  limit: 100,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT * FROM billing_cancellation_feedback WHERE account_id = ${ctx.env.actorId} ORDER BY id
    `);
    return { billing_cancellation_feedback: rows };
  },
});
