import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

export const openSpaceSessions = defineQuery({
  name: 'openSpaceSessions',
  changesWith: 'owner',
  heldByNewOwner: true,
  limit: 20,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT id, space_id, device_id, opened_at, join_announced, participation_revision, deleted_at
      FROM spaces_open_sessions
      WHERE device_id = ${ctx.env.deviceId}
      ORDER BY id
`);
    return { spaces_open_sessions: rows };
  },
});
