import sql, { ident, idents, join } from '@platform/sql-shared/sql';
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

// Ordered from widest to narrowest audience for old, whole-row requests.
const visibility = ['everyone', 'friends', 'nobody'] as const;
const columns = {
  accountPrivate: ['account_private', [false, true]],
  profileVisibility: ['profile_visibility', visibility],
  locationVisibility: [
    'location_visibility',
    ['city', 'region', 'country', 'nobody'],
  ],
  activityVisibility: ['activity_visibility', visibility],
  friendsVisibility: ['friends_visibility', visibility],
  matchesVisibility: ['matches_visibility', visibility],
  statsVisibility: ['stats_visibility', visibility],
  presenceVisibility: ['presence_visibility', visibility],
  friendRequestsPolicy: [
    'friend_requests_policy',
    ['everyone', 'friends_of_friends', 'nobody'],
  ],
  spaceInvitesPolicy: ['space_invites_policy', visibility],
  discoverableInSearch: ['discoverable_in_search', [true, false]],
  discoverableInRecommendations: [
    'discoverable_in_recommendations',
    [true, false],
  ],
} satisfies {
  [K in keyof SocialPrivacySettings]: [
    string,
    readonly SocialPrivacySettings[K][],
  ];
};

function assignment(
  key: keyof SocialPrivacySettings,
  patch: UpdatePrivacySettingsInput,
  legacy: boolean
) {
  const [name, choices] = columns[key];
  const column = ident(name);
  const next = ident(`EXCLUDED.${name}`);
  // A queued snapshot cannot tell us which field the person meant to edit.
  // It may narrow access, but only an explicit patch may widen it again.
  if (legacy) {
    const stricter = choices.slice(
      choices.findIndex((value) => value === patch[key]) + 1
    );
    if (stricter.length > 0) {
      const current = ident(`profile_privacy_settings.${name}`);
      return sql`${column} = CASE WHEN COALESCE(${current}, ${DEFAULT_SOCIAL_PRIVACY[key]}) IN (${join(stricter)})
        THEN ${current} ELSE ${next} END`;
    }
  }
  return sql`${column} = ${next}`;
}

export const updatePrivacySettingsMutation = defineMutation({
  name: 'updatePrivacySettings',
  concerns: 'owner',
  args: updatePrivacySettingsArgs,
  async run({ tx, env }, args) {
    const id = env.actorId;
    const changed = fields.filter((key) => args[key] !== undefined);
    const legacy = changed.length === fields.length;
    const values = fields.map(
      (key) => args[key] ?? DEFAULT_SOCIAL_PRIVACY[key]
    );
    await tx.run(sql`
      INSERT INTO profile_privacy_settings (id, owner_id, ${idents(fields.map((key) => columns[key][0]))})
      VALUES (${id}, ${id}, ${join(values)})
      ON CONFLICT (owner_id) DO UPDATE SET
        ${join(changed.map((key) => assignment(key, args, legacy)))}
      WHERE profile_privacy_settings.deleted_at IS NULL
    `);
  },
});
