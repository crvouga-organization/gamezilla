import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import type { PortraitPurpose } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { JSX } from '@solidjs/web';

export type SpaceGuestMembershipAvatarProps = {
  /** Guest member / account id (also the profile id). */
  membershipId: string;
  purpose: PortraitPurpose;
};

export function SpaceGuestMembershipAvatar(
  props: SpaceGuestMembershipAvatarProps
): JSX.Element {
  return (
    <UserProfileAvatar profileId={props.membershipId} purpose={props.purpose} />
  );
}
