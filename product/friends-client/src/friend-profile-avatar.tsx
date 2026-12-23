import type { FriendProfile } from '@product/friends-shared/friends-types';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';

export type FriendProfileAvatarProps = {
  readonly profile: FriendProfile;
  readonly purpose: PortraitPurpose;
  /** The name the row shows; its initials stand in for a missing picture. */
  readonly name?: string | undefined;
};

export function FriendProfileAvatar(
  props: FriendProfileAvatarProps
): JSX.Element {
  return (
    <DeviceAvatar
      avatarConfig={parseAvatarConfig(props.profile.avatarConfig)}
      seedFallback={props.profile.userId}
      name={props.name}
      purpose={props.purpose}
    />
  );
}
