import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readOwnProfileDetailsRows } from './own-profile-batch-read';

export const ownProfileDetails = defineQuery({
  hydrates: ['profile_details'],
  name: 'ownProfileDetails',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readOwnProfileDetailsRows(ctx, () =>
      ctx.db.query(sql`
        SELECT
          id, owner_id, city, region, country, timezone, latitude_micros,
          longitude_micros, play_style, show_badge, profile_theme, profile_pet, setup_presets, languages,
          created_at, updated_at, deleted_at
        FROM profile_details
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { profile_details: rows };
  },
});
