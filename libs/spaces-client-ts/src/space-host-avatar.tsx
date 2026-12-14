import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import type { PortraitPurpose } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { JSX } from '@solidjs/web';

import { useSpaceHostMembershipDisplay } from './use-space-host-membership-display';

export type SpaceHostAvatarProps = {
  spaceId: string;
  purpose: PortraitPurpose;
};

export function SpaceHostAvatar(props: SpaceHostAvatarProps): JSX.Element {
  const host = useSpaceHostMembershipDisplay(() => props.spaceId);
  return (
    <UserProfileAvatar
      profileId={host()?.profileId ?? null}
      purpose={props.purpose}
    />
  );
}
