import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';

export const PROFILE_PRIVACY: AccountPrivacyContribution = {
  name: 'profile',
  tables: [
    'profile',
    'profile_details',
    'profile_privacy_settings',
    'profile_activity_posts',
    'profile_activity_reactions',
  ],
  snapshot: async ({ tx, env }) => {
    const [profiles, details, privacy, posts, reactions] = await Promise.all([
      tx.query(
        sql<
          Record<string, unknown>
        >`SELECT username, avatar_config, username_changed_at, created_at FROM profile WHERE id = ${env.actorId} AND deleted_at IS NULL`
      ),
      tx.query(
        sql<
          Record<string, unknown>
        >`SELECT display_name, bio, street_address, city, region, postal_code, country, timezone, latitude_micros, longitude_micros, languages, favorite_games, interests, play_style, setup_presets, show_badge, profile_theme, profile_pet FROM profile_details WHERE owner_id = ${env.actorId} AND deleted_at IS NULL`
      ),
      tx.query(
        sql<
          Record<string, unknown>
        >`SELECT account_private, profile_visibility, location_visibility, activity_visibility, friends_visibility, matches_visibility, stats_visibility, presence_visibility, friend_requests_policy, space_invites_policy, discoverable_in_search, discoverable_in_recommendations FROM profile_privacy_settings WHERE owner_id = ${env.actorId} AND deleted_at IS NULL`
      ),
      tx.query(
        sql<
          Record<string, unknown>
        >`SELECT id, body, kind, game_id, visibility, created_at FROM profile_activity_posts WHERE author_id = ${env.actorId} AND deleted_at IS NULL`
      ),
      tx.query(
        sql<
          Record<string, unknown>
        >`SELECT target_key, emoji, created_at FROM profile_activity_reactions WHERE user_id = ${env.actorId} AND deleted_at IS NULL`
      ),
    ]);
    return [...profiles, ...details, ...privacy, ...posts, ...reactions];
  },
  withdrawalStatus: 'immediate',
  withdraw: async ({ tx, env }) => {
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE profile SET deleted_at = ${now} WHERE id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE profile_details SET deleted_at = ${now} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE profile_privacy_settings SET deleted_at = ${now} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE profile_activity_posts SET deleted_at = ${now} WHERE author_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE profile_activity_reactions SET deleted_at = ${now} WHERE user_id = ${env.actorId} OR target_owner_id = ${env.actorId}`
    );
  },
  erase: async ({ tx, env }) => {
    await tx.run(
      sql`UPDATE profile SET username = ${''}, username_norm = ${null}, avatar_config = ${null}, username_changed_at = ${null} WHERE id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
    await tx.run(
      sql`UPDATE profile_details SET display_name = ${null}, bio = ${null}, street_address = ${null}, city = ${null}, region = ${null}, postal_code = ${null}, country = ${null}, timezone = ${null}, latitude_micros = ${null}, longitude_micros = ${null}, languages = ${null}, favorite_games = ${null}, interests = ${null}, play_style = ${null}, show_badge = ${null}, profile_theme = ${null}, profile_pet = ${null}, setup_presets = ${null} WHERE owner_id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
    await tx.run(
      sql`UPDATE profile_activity_posts SET body = ${''}, game_id = NULL, author_id = NULL, visibility = NULL, kind = NULL WHERE author_id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
    await tx.run(sql`
      UPDATE profile_activity_reactions
      SET user_id = NULL, target_owner_id = NULL, target_key = NULL, emoji = NULL
      WHERE (user_id = ${env.actorId} OR target_owner_id = ${env.actorId}) AND deleted_at IS NOT NULL
    `);
    await tx.run(sql`
      UPDATE profile_privacy_settings
      SET account_private = NULL, profile_visibility = NULL, location_visibility = NULL,
          activity_visibility = NULL, friends_visibility = NULL, matches_visibility = NULL,
          stats_visibility = NULL, presence_visibility = NULL, friend_requests_policy = NULL,
          space_invites_policy = NULL, discoverable_in_search = NULL, discoverable_in_recommendations = NULL
      WHERE owner_id = ${env.actorId} AND deleted_at IS NOT NULL
    `);
  },
};
