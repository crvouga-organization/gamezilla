import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { decideInMutationSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import * as z from 'zod';
import { memberId, spaceIdArgs } from './space-mutation-helpers';
import { readSpacePermissionState } from './space-permission';
import { removeSpaceRoomMember } from './space-withdrawal';

export const removeSpaceUserMutation = defineMutation({
  name: 'removeSpaceUser',
  args: spaceIdArgs.extend({ userId: z.string().min(1) }),
  async run({ tx, env }, { spaceId, userId }) {
    const spaceState = await readSpacePermissionState(tx, env, spaceId);
    const decision = decideInMutationSnapshot(
      spaceState.permissions,
      PERMISSION.spacesManageMembers,
      { spacePresence: spaceState.presence }
    );
    if (!decision.allowed) {
      throw new MutationError(
        'SPACE_PERMISSION_DENIED',
        'Only the host can manage space users.'
      );
    }
    if (userId === spaceState.hostMemberId) {
      throw new MutationError(
        'SPACE_INVALID_INPUT',
        'Use Leave to stop your space.'
      );
    }
    await tx.run(sql`
      UPDATE spaces_users
      SET deleted_at = ${env.now().toISOString()}, joined = ${false},
        participation_revision = participation_revision + 1
      WHERE id = ${spaceUserEntityId(spaceId, userId)}
        AND deleted_at IS NULL
    `);
    await removeSpaceRoomMember({ tx, env }, spaceId, userId, memberId(env));
  },
});
