import { decideInMutationSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { settleAll } from '@pkgs/async-root-shared-ts/settle-all';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';

import { spaceUserEntityId } from './participation-ids';
import {
  closeSession,
  memberId,
  spaceIdArgs,
  stopSpace,
} from './space-mutation-helpers';
import { readSpacePermissionState } from './space-permission';
import { announceSpaceRoomMembership } from './space-withdrawal';
import { playerLeftEvent } from './telemetry';

async function departSpaceSeat(
  tx: Parameters<typeof closeSession>[0],
  env: Parameters<typeof closeSession>[1],
  spaceId: string
): Promise<void> {
  const now = env.now().toISOString();
  const actorMemberId = memberId(env);
  const membershipEventId = env.createId();
  await settleAll([
    announceSpaceRoomMembership(
      { tx, env },
      {
        id: membershipEventId,
        spaceId,
        change: 'left',
        memberId: actorMemberId,
      }
    ),
    tx.run(sql`
      UPDATE spaces_users
      SET deleted_at = ${now}, joined = ${false},
        participation_revision = participation_revision + 1
      WHERE id = ${spaceUserEntityId(spaceId, actorMemberId)}
        AND deleted_at IS NULL
    `),
    closeSession(tx, env, spaceId),
    playerLeftEvent.record(
      { tx, env },
      {
        id: membershipEventId,
        attributes: { 'space.id': spaceId, 'subject.id': env.actorId },
      }
    ),
  ]);
}

export const leaveSpaceMutation = defineMutation({
  name: 'leaveSpace',
  args: spaceIdArgs.extend({
    stopIfLastSeat: z.boolean().optional(),
    endIfLastSeat: z.boolean().optional(),
  }),
  async run({ tx, env }, { spaceId, stopIfLastSeat: stopFlag, endIfLastSeat }) {
    const stopIfLastSeat = stopFlag === true || endIfLastSeat === true;
    const { permissions, presence } = await readSpacePermissionState(
      tx,
      env,
      spaceId
    );
    const scope = { spacePresence: presence };
    if (
      !decideInMutationSnapshot(permissions, PERMISSION.spacesLeave, scope)
        .allowed
    ) {
      throw new MutationError(
        'SPACE_PERMISSION_DENIED',
        'You are not in this space.'
      );
    }
    const mayStop = decideInMutationSnapshot(
      permissions,
      PERMISSION.spacesStop,
      scope
    ).allowed;
    if (stopIfLastSeat && !mayStop) {
      throw new MutationError(
        'SPACE_WRITE_DENIED',
        'Not allowed to stop this space.'
      );
    }
    if (mayStop) {
      await stopSpace(tx, env, spaceId);
      return;
    }
    await departSpaceSeat(tx, env, spaceId);
  },
});
