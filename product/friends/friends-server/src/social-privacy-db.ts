import {
  DEFAULT_SOCIAL_PRIVACY,
  type FriendRequestPolicy,
  type LocationVisibilityLevel,
  type SocialPrivacySettings,
  type SpaceInvitePolicy,
  type VisibilityLevel,
} from '@libs/profile-shared-ts/social-types';

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return fallback;
}

function asVisibility(
  value: unknown,
  fallback: VisibilityLevel
): VisibilityLevel {
  if (value === 'everyone' || value === 'friends' || value === 'nobody')
    return value;
  return fallback;
}

function asLocationVis(
  value: unknown,
  fallback: LocationVisibilityLevel
): LocationVisibilityLevel {
  if (
    value === 'city' ||
    value === 'region' ||
    value === 'country' ||
    value === 'nobody'
  ) {
    return value;
  }
  return fallback;
}

function asFriendPolicy(
  value: unknown,
  fallback: FriendRequestPolicy
): FriendRequestPolicy {
  if (
    value === 'everyone' ||
    value === 'friends_of_friends' ||
    value === 'nobody'
  ) {
    return value;
  }
  return fallback;
}

function asSpacePolicy(
  value: unknown,
  fallback: SpaceInvitePolicy
): SpaceInvitePolicy {
  if (value === 'everyone' || value === 'friends' || value === 'nobody')
    return value;
  return fallback;
}

export function privacyFromRow(
  row: Record<string, unknown> | undefined
): SocialPrivacySettings {
  if (row === undefined) return DEFAULT_SOCIAL_PRIVACY;
  return {
    accountPrivate: toBool(
      row['account_private'],
      DEFAULT_SOCIAL_PRIVACY.accountPrivate
    ),
    profileVisibility: asVisibility(
      row['profile_visibility'],
      DEFAULT_SOCIAL_PRIVACY.profileVisibility
    ),
    locationVisibility: asLocationVis(
      row['location_visibility'],
      DEFAULT_SOCIAL_PRIVACY.locationVisibility
    ),
    activityVisibility: asVisibility(
      row['activity_visibility'],
      DEFAULT_SOCIAL_PRIVACY.activityVisibility
    ),
    friendsVisibility: asVisibility(
      row['friends_visibility'],
      DEFAULT_SOCIAL_PRIVACY.friendsVisibility
    ),
    matchesVisibility: asVisibility(
      row['matches_visibility'],
      DEFAULT_SOCIAL_PRIVACY.matchesVisibility
    ),
    statsVisibility: asVisibility(
      row['stats_visibility'],
      DEFAULT_SOCIAL_PRIVACY.statsVisibility
    ),
    presenceVisibility: asVisibility(
      row['presence_visibility'],
      DEFAULT_SOCIAL_PRIVACY.presenceVisibility
    ),
    friendRequestsPolicy: asFriendPolicy(
      row['friend_requests_policy'],
      DEFAULT_SOCIAL_PRIVACY.friendRequestsPolicy
    ),
    spaceInvitesPolicy: asSpacePolicy(
      row['space_invites_policy'],
      DEFAULT_SOCIAL_PRIVACY.spaceInvitesPolicy
    ),
    discoverableInSearch: toBool(
      row['discoverable_in_search'],
      DEFAULT_SOCIAL_PRIVACY.discoverableInSearch
    ),
    discoverableInRecommendations: toBool(
      row['discoverable_in_recommendations'],
      DEFAULT_SOCIAL_PRIVACY.discoverableInRecommendations
    ),
  };
}
