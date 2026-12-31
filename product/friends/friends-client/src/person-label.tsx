import { t } from '@lingui/core/macro';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { usernameLabel } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';

export function personLabel(
  moderation: AppModeration,
  { username, userId }: Pick<FriendProfile, 'username' | 'userId'>
): string {
  return usernameLabel(moderation, username, userId) || t`Player`;
}
