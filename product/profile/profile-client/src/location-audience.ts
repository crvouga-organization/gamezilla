import type { SocialPrivacySettings } from '@libs/profile-shared-ts/social-types';

export type LocationPrivacy = Pick<
  SocialPrivacySettings,
  'accountPrivate' | 'profileVisibility' | 'locationVisibility'
>;

export type LocationAudience =
  | { readonly shown: 'nothing' }
  | {
      readonly shown: 'city' | 'region' | 'country';
      readonly to: 'everyone' | 'friends';
    };

export function locationAudience(privacy: LocationPrivacy): LocationAudience {
  const shown = privacy.locationVisibility;
  if (shown === 'nobody' || privacy.profileVisibility === 'nobody')
    return { shown: 'nothing' };
  const friendsOnly =
    privacy.accountPrivate || privacy.profileVisibility === 'friends';
  return { shown, to: friendsOnly ? 'friends' : 'everyone' };
}
