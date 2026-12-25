import { RefusedChangeNotice } from '@product/app-env-client/refused-change-notice';
import { patchAvatarMutation } from '@product/profile-shared/patch-avatar-mutation';
import type { JSX } from '@solidjs/web';

const AVATAR_CHANGES: readonly string[] = [patchAvatarMutation.name];

/** A refused avatar change, inline on the profile and the avatar editor. */
export function AvatarRefusedChangeNotice(): JSX.Element {
  return <RefusedChangeNotice mutations={AVATAR_CHANGES} />;
}
