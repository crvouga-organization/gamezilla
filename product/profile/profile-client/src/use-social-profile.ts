import { createSteadySignal } from '@platform/clock-client/steady';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  userActivityFeed,
  userFriendsList,
  userProfileView,
} from '@product/profile-shared/social-result-queries';
import {
  privacySettingsByOwnerSql,
  profileDetailsByOwnerSql,
} from '@product/profile-shared/social-row-sql';
import {
  DEFAULT_SOCIAL_PRIVACY,
  EMPTY_PROFILE_DETAILS,
  type FriendRequestPolicy,
  type LocationVisibilityLevel,
  type PlayStyle,
  type ProfileDetails,
  type SocialPrivacySettings,
  type SpaceInvitePolicy,
  type VisibilityLevel,
} from '@product/profile-shared/social-types';
import {
  type UpdatePrivacySettingsInput,
  updatePrivacySettingsMutation,
} from '@product/profile-shared/update-privacy-settings-mutation';
import {
  type UpdateProfileDetailsInput,
  updateProfileDetailsMutation,
} from '@product/profile-shared/update-profile-details-mutation';
import { createMemo, createSignal } from 'solid-js';
import { useProfileRefusal } from './profile-refusal';

function asPlayStyle(raw: unknown): PlayStyle | null {
  if (
    raw === 'casual' ||
    raw === 'competitive' ||
    raw === 'social' ||
    raw === 'learner'
  ) {
    return raw;
  }
  return null;
}

function asStr(raw: unknown): string | null {
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
}

function asNum(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function asBool(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  return fallback;
}

function asVis(raw: unknown, fallback: VisibilityLevel): VisibilityLevel {
  if (raw === 'everyone' || raw === 'friends' || raw === 'nobody') return raw;
  return fallback;
}

function asLocVis(
  raw: unknown,
  fallback: LocationVisibilityLevel
): LocationVisibilityLevel {
  if (
    raw === 'city' ||
    raw === 'region' ||
    raw === 'country' ||
    raw === 'nobody'
  ) {
    return raw;
  }
  return fallback;
}

function asFriendPolicy(
  raw: unknown,
  fallback: FriendRequestPolicy
): FriendRequestPolicy {
  if (raw === 'everyone' || raw === 'friends_of_friends' || raw === 'nobody') {
    return raw;
  }
  return fallback;
}

function asSpacePolicy(
  raw: unknown,
  fallback: SpaceInvitePolicy
): SpaceInvitePolicy {
  if (raw === 'everyone' || raw === 'friends' || raw === 'nobody') return raw;
  return fallback;
}

function detailsFromRow(
  r: Record<string, unknown> | undefined
): ProfileDetails {
  if (r === undefined) return EMPTY_PROFILE_DETAILS;
  return {
    city: asStr(r['city']),
    region: asStr(r['region']),
    country: asStr(r['country']),
    timezone: asStr(r['timezone']),
    latitudeMicros: asNum(r['latitude_micros']),
    longitudeMicros: asNum(r['longitude_micros']),
    playStyle: asPlayStyle(r['play_style']),
  };
}

function privacyFromRow(
  r: Record<string, unknown> | undefined
): SocialPrivacySettings {
  if (r === undefined) return DEFAULT_SOCIAL_PRIVACY;
  return {
    accountPrivate: asBool(
      r['account_private'],
      DEFAULT_SOCIAL_PRIVACY.accountPrivate
    ),
    profileVisibility: asVis(
      r['profile_visibility'],
      DEFAULT_SOCIAL_PRIVACY.profileVisibility
    ),
    locationVisibility: asLocVis(
      r['location_visibility'],
      DEFAULT_SOCIAL_PRIVACY.locationVisibility
    ),
    activityVisibility: asVis(
      r['activity_visibility'],
      DEFAULT_SOCIAL_PRIVACY.activityVisibility
    ),
    friendsVisibility: asVis(
      r['friends_visibility'],
      DEFAULT_SOCIAL_PRIVACY.friendsVisibility
    ),
    matchesVisibility: asVis(
      r['matches_visibility'],
      DEFAULT_SOCIAL_PRIVACY.matchesVisibility
    ),
    statsVisibility: asVis(
      r['stats_visibility'],
      DEFAULT_SOCIAL_PRIVACY.statsVisibility
    ),
    presenceVisibility: asVis(
      r['presence_visibility'],
      DEFAULT_SOCIAL_PRIVACY.presenceVisibility
    ),
    friendRequestsPolicy: asFriendPolicy(
      r['friend_requests_policy'],
      DEFAULT_SOCIAL_PRIVACY.friendRequestsPolicy
    ),
    spaceInvitesPolicy: asSpacePolicy(
      r['space_invites_policy'],
      DEFAULT_SOCIAL_PRIVACY.spaceInvitesPolicy
    ),
    discoverableInSearch: asBool(
      r['discoverable_in_search'],
      DEFAULT_SOCIAL_PRIVACY.discoverableInSearch
    ),
    discoverableInRecommendations: asBool(
      r['discoverable_in_recommendations'],
      DEFAULT_SOCIAL_PRIVACY.discoverableInRecommendations
    ),
  };
}

export function useOwnProfileDetails() {
  const myId = useMyId();
  const { rows, isLoading } = createQuery(() =>
    profileDetailsByOwnerSql(myId())
  );
  const mutations = useMutationClient();
  const refused = useProfileRefusal();
  const [isSaving, setIsSaving] = createSignal(false);
  const details = createMemo((): ProfileDetails => detailsFromRow(rows()[0]));
  const saveDetails = async (input: UpdateProfileDetailsInput) => {
    setIsSaving(true);
    try {
      const result = await mutations.mutate(
        updateProfileDetailsMutation,
        input
      );
      if (!result.ok) {
        const failure = result.failures[0];
        throw Object.assign(refused(failure), { code: failure?.code });
      }
    } finally {
      setIsSaving(false);
    }
  };
  return { details, isLoading, saveDetails, isSaving };
}

type PrivacyEdit = {
  readonly ownerId: string;
  readonly patch: UpdatePrivacySettingsInput;
};

export function useOwnPrivacySettings() {
  const myId = useMyId();
  const { rows, isLoading: reading } = createQuery(() =>
    privacySettingsByOwnerSql(myId())
  );
  const isLoading = () => !myId() || reading();
  const mutations = useMutationClient();
  const refused = useProfileRefusal();
  const [saved, setSaved] = createSteadySignal(
    () => ({ ownerId: myId(), row: rows()[0] }),
    ({ ownerId, row }) =>
      privacyFromRow(row?.['owner_id'] === ownerId ? row : undefined)
  );
  const [pending, setPending] = createSignal<readonly PrivacyEdit[]>([]);
  const edits = createMemo(() =>
    pending().filter((edit) => edit.ownerId === myId())
  );
  const isSaving = () => edits().length > 0;
  const settings = createMemo((): SocialPrivacySettings => {
    const value = { ...saved() };
    for (const edit of edits()) Object.assign(value, edit.patch);
    return value;
  });
  const savePrivacy = async (input: UpdatePrivacySettingsInput) => {
    if (isLoading()) throw new Error('Privacy settings have not loaded');
    const edit = { ownerId: myId(), patch: input };
    setPending((current) => [...current, edit]);
    try {
      const result = await mutations.mutate(
        updatePrivacySettingsMutation,
        input
      );
      if (!result.ok) throw refused(result.failures[0]);
      if (edit.ownerId === myId()) {
        setSaved((current) => ({ ...current, ...input }));
      }
    } finally {
      setPending((current) => current.filter((item) => item !== edit));
    }
  };
  return { settings, isLoading, savePrivacy, isSaving };
}

export function useUserProfileView(userId: () => string) {
  return createQuery(userProfileView, () => ({
    userId: userId() || '__pending__',
  }));
}

export function useUserActivityFeed(userId: () => string) {
  return createQuery(userActivityFeed, () => ({
    userId: userId() || '__pending__',
  }));
}

export function useUserFriendsList(userId: () => string) {
  return createQuery(userFriendsList, () => ({
    userId: userId() || '__pending__',
  }));
}
