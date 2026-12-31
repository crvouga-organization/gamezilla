import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import { DinosaurPortrait } from '@platform/ui-semantic-client/semantic-portrait';
import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import { dinosaurFromAvatar } from '@product/profile-shared/profile-appearance';
import type { JSX } from '@solidjs/web';

export type DeviceAvatarProps = {
  avatarConfig: AvatarConfig | null;
  seedFallback: string;
  purpose: PortraitPurpose;
  name?: string | null | undefined;
};

export function DeviceAvatar(props: DeviceAvatarProps): JSX.Element {
  return (
    <DinosaurPortrait
      purpose={props.purpose}
      look={dinosaurFromAvatar(props.avatarConfig)}
    />
  );
}
