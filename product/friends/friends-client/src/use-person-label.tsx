import { useLingui } from '@platform/lingui-solid-client/macro';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';

export function usePersonLabel(): (person: FriendProfile) => string {
  const { t } = useLingui();
  const moderation = useModeration();
  return (person) =>
    usernameLabel(moderation(), person.username, person.userId) || t`Player`;
}
