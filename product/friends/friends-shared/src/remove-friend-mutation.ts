import { readMutationPermissionSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import { requireFriendsUseInSnapshot } from './friends-actor';
import { FRIENDS_NOT_FOUND, FRIENDS_SELF } from './friends-mutation-codes';
import { FriendshipRepository } from './friendship-repository';

export const removeFriendMutation = defineMutation({
  name: 'removeFriend',
  args: z.object({ userId: z.string().min(1) }),
  async run({ tx, env }, { userId }) {
    const repo = new FriendshipRepository(tx);
    const [permissions, friendshipId] = await Promise.all([
      readMutationPermissionSnapshot({ tx, env }),
      env.actorId === userId
        ? Promise.resolve<string | null>(null)
        : repo.findId(env.actorId, userId),
    ]);
    const actor = requireFriendsUseInSnapshot(permissions, env);
    if (actor === userId) {
      throw new MutationError(FRIENDS_SELF, 'Cannot remove yourself.');
    }
    if (friendshipId === null) {
      throw new MutationError(FRIENDS_NOT_FOUND, 'Friendship not found.');
    }
    await repo.softDeleteById(friendshipId, env.now().toISOString());
  },
});
