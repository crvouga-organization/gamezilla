import sql, { join, type Sql } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import * as z from 'zod';
import {
  DEFAULT_SOCIAL_PRIVACY,
  friendRequestPolicySchema,
  locationVisibilitySchema,
  type SocialPrivacySettings,
  spaceInvitePolicySchema,
  visibilityLevelSchema,
} from './social-types';

const updatePrivacySettingsArgs = z
  .strictObject({
    accountPrivate: z.boolean().exactOptional(),
    profileVisibility: visibilityLevelSchema.exactOptional(),
    locationVisibility: locationVisibilitySchema.exactOptional(),
    activityVisibility: visibilityLevelSchema.exactOptional(),
    friendsVisibility: visibilityLevelSchema.exactOptional(),
    matchesVisibility: visibilityLevelSchema.exactOptional(),
    statsVisibility: visibilityLevelSchema.exactOptional(),
    presenceVisibility: visibilityLevelSchema.exactOptional(),
    friendRequestsPolicy: friendRequestPolicySchema.exactOptional(),
    spaceInvitesPolicy: spaceInvitePolicySchema.exactOptional(),
    discoverableInSearch: z.boolean().exactOptional(),
    discoverableInRecommendations: z.boolean().exactOptional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);

const fields = updatePrivacySettingsArgs.keyof().options;

export type UpdatePrivacySettingsInput = z.infer<
  typeof updatePrivacySettingsArgs
>;

const visibility = ['everyone', 'friends', 'nobody'] as const;
const widestFirst = {
  accountPrivate: [false, true],
  profileVisibility: visibility,
  locationVisibility: ['city', 'region', 'country', 'nobody'],
  activityVisibility: visibility,
  friendsVisibility: visibility,
  matchesVisibility: visibility,
  statsVisibility: visibility,
  presenceVisibility: visibility,
  friendRequestsPolicy: ['everyone', 'friends_of_friends', 'nobody'],
  spaceInvitesPolicy: visibility,
  discoverableInSearch: [true, false],
  discoverableInRecommendations: [true, false],
} satisfies {
  [K in keyof SocialPrivacySettings]: readonly SocialPrivacySettings[K][];
};

function privacyUpdates(patch: UpdatePrivacySettingsInput) {
  const queuedSnapshot = fields.every((key) => patch[key] !== undefined);
  return (key: keyof SocialPrivacySettings, current: Sql<unknown>) => {
    const next = patch[key];
    if (next === undefined) return current;
    if (!queuedSnapshot) return next;
    const choices = widestFirst[key];
    const stricter = choices
      .slice(choices.findIndex((value) => value === next) + 1)
      .map((value) => sql`${value}`);
    if (stricter.length === 0) return next;
    return sql`CASE WHEN COALESCE(${current}, ${DEFAULT_SOCIAL_PRIVACY[key]}) IN (${join(stricter)})
      THEN ${current} ELSE ${next} END`;
  };
}

export const updatePrivacySettingsMutation = defineMutation({
  name: 'updatePrivacySettings',
  concerns: 'owner',
  args: updatePrivacySettingsArgs,
  async run({ tx, env }, args) {
    const id = env.actorId;
    const initial = { ...DEFAULT_SOCIAL_PRIVACY, ...args };
    const update = privacyUpdates(args);
    await tx.run(sql`
      INSERT INTO profile_privacy_settings (
        id, owner_id, account_private, profile_visibility, location_visibility,
        activity_visibility, friends_visibility, matches_visibility,
        stats_visibility, presence_visibility, friend_requests_policy,
        space_invites_policy, discoverable_in_search,
        discoverable_in_recommendations
      ) VALUES (
        ${id}, ${id}, ${initial.accountPrivate}, ${initial.profileVisibility},
        ${initial.locationVisibility}, ${initial.activityVisibility},
        ${initial.friendsVisibility}, ${initial.matchesVisibility},
        ${initial.statsVisibility}, ${initial.presenceVisibility},
        ${initial.friendRequestsPolicy}, ${initial.spaceInvitesPolicy},
        ${initial.discoverableInSearch}, ${initial.discoverableInRecommendations}
      )
      ON CONFLICT (owner_id) DO UPDATE SET
        account_private = ${update('accountPrivate', sql`profile_privacy_settings.account_private`)},
        profile_visibility = ${update('profileVisibility', sql`profile_privacy_settings.profile_visibility`)},
        location_visibility = ${update('locationVisibility', sql`profile_privacy_settings.location_visibility`)},
        activity_visibility = ${update('activityVisibility', sql`profile_privacy_settings.activity_visibility`)},
        friends_visibility = ${update('friendsVisibility', sql`profile_privacy_settings.friends_visibility`)},
        matches_visibility = ${update('matchesVisibility', sql`profile_privacy_settings.matches_visibility`)},
        stats_visibility = ${update('statsVisibility', sql`profile_privacy_settings.stats_visibility`)},
        presence_visibility = ${update('presenceVisibility', sql`profile_privacy_settings.presence_visibility`)},
        friend_requests_policy = ${update('friendRequestsPolicy', sql`profile_privacy_settings.friend_requests_policy`)},
        space_invites_policy = ${update('spaceInvitesPolicy', sql`profile_privacy_settings.space_invites_policy`)},
        discoverable_in_search = ${update('discoverableInSearch', sql`profile_privacy_settings.discoverable_in_search`)},
        discoverable_in_recommendations = ${update('discoverableInRecommendations', sql`profile_privacy_settings.discoverable_in_recommendations`)}
      WHERE profile_privacy_settings.deleted_at IS NULL
    `);
  },
});
