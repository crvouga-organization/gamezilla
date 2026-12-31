import { RefusedChangeNotice } from '@product/app-env-client/refused-change-notice';
import { updateProfileAppearanceMutation } from '@product/profile-shared/update-profile-appearance-mutation';
import type { JSX } from '@solidjs/web';

const AVATAR_CHANGES: readonly string[] = [
  updateProfileAppearanceMutation.name,
];

/** A refused avatar change, inline on the profile and the avatar editor. */
export function AvatarRefusedChangeNotice(): JSX.Element {
  return <RefusedChangeNotice mutations={AVATAR_CHANGES} />;
}
