import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@product/profile-shared/username';

export function useUsernameErrorText(): (
  error: { readonly code: string } | null
) => string {
  const { t } = useLingui();
  return (error) => {
    switch (error?.code) {
      case 'USERNAME_TAKEN':
        return t`Username is taken. Try another name.`;
      case 'USERNAME_TOO_SHORT':
        return t`Username needs at least ${USERNAME_MIN_LENGTH} characters`;
      case 'USERNAME_TOO_LONG':
        return t`Username can have at most ${USERNAME_MAX_LENGTH} characters`;
      case 'USERNAME_INVALID_FORMAT':
        return t`Username can only use letters, numbers, and _`;
      case 'USERNAME_EMPTY':
        return t`Username is required`;
      case 'USERNAME_BLOCKED':
        return t`That username is not allowed`;
      default:
        return t`Couldn't save`;
    }
  };
}
