import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { readOwnPrivacySettingsRows } from './own-profile-batch-read';

export const ownPrivacySettings = defineQuery({
  hydrates: ['profile_privacy_settings'],
  name: 'ownPrivacySettings',
  changesWith: 'owner',
  async run(ctx) {
    const rows = await readOwnPrivacySettingsRows(ctx, () =>
      ctx.db.query(sql`
        SELECT
          id, owner_id, account_private, profile_visibility, location_visibility,
          activity_visibility, friends_visibility, matches_visibility,
          stats_visibility, presence_visibility, friend_requests_policy,
          space_invites_policy, discoverable_in_search,
          discoverable_in_recommendations, created_at, updated_at, deleted_at
        FROM profile_privacy_settings
        WHERE owner_id = ${ctx.env.actorId}
        ORDER BY id
      `)
    );
    return { profile_privacy_settings: rows };
  },
});
