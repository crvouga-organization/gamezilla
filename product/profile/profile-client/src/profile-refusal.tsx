import { useLingui } from '@platform/lingui-solid-client/macro';
import { explained } from '@platform/ui-semantic-client/semantic-content';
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

type Refusal = {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
};

export function useProfileRefusal(): (refusal: Refusal | undefined) => Error {
  const { t } = useLingui();
  return (refusal) => {
    switch (refusal?.code) {
      case 'PLACE_NAME_NOT_ALLOWED':
        return explained(
          t`That place name can't be used. Change the city, region or country and save again.`
        );
      case 'INVALID_AVATAR_CONFIG':
        return explained(
          t`That seed can't be used. Change it or press Shuffle, then save again.`
        );
      default:
        return new Error(refusal?.message);
    }
  };
}
