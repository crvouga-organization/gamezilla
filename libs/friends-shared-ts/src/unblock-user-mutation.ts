import { readMutationPermissionSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { lockOwners } from '@pkgs/matchmaking-sql-shared-ts/owner-repository';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import { requireFriendsUseInSnapshot } from './friends-actor';
import { FRIENDS_SELF } from './friends-mutation-codes';
import { BlockChanged } from './friends-outbox-messages';
import { UserBlockRepository } from './user-block-repository';

export const unblockUserMutation = defineMutation({
  name: 'unblockUser',
  args: z.object({ userId: z.string().min(1) }),
  async run({ tx, env }, { userId }) {
    if (env.serverNow !== undefined && env.actorId !== userId) {
      await lockOwners(
        tx,
        [env.actorId, userId],
        env.serverNow().toISOString()
      );
    }
    const repo = new UserBlockRepository(tx);
    const [permissions, blockId] = await Promise.all([
      readMutationPermissionSnapshot({ tx, env }),
      env.actorId === userId
        ? Promise.resolve<string | null>(null)
        : repo.findId(env.actorId, userId),
    ]);
    const actor = requireFriendsUseInSnapshot(permissions, env);
    if (actor === userId) {
      throw new MutationError(FRIENDS_SELF, 'Cannot unblock yourself.');
    }
    if (blockId !== null) {
      await repo.softDeleteById(blockId, env.now().toISOString());
    }
    if (env.serverNow !== undefined) {
      await new Outbox({ tx, env }).send({
        id: `friends.outbox/block-changed:${env.createId()}`,
        message: BlockChanged({ blockerId: actor, blockedId: userId }),
      });
    }
  },
});
