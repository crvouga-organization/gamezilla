import { useLingui } from '@platform/lingui-solid-client/macro';

export function useFriendRequestErrorText(): (code: string) => string {
  const { t } = useLingui();
  return (code) => {
    switch (code) {
      case 'FRIENDS_BLOCKED':
        return t`Your friend request could not be shared because the person is unavailable.`;
      case 'FRIENDS_COOLDOWN':
        return t`Please wait before sending another friend request.`;
      case 'FRIENDS_REQUEST_EXISTS':
        return t`This person already sent you a friend request.`;
      case 'FRIENDS_ALREADY_FRIENDS':
        return t`You are already friends with this person.`;
      case 'FRIENDS_REQUESTS_DISABLED':
        return t`You can't send this person a friend request right now.`;
      default:
        return t`Your friend request could not be shared. Try again.`;
    }
  };
}
