import { settleAll } from '@platform/async-shared/settle-all';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationReadAheadAuth,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import { decideInMutationSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  resolveSpaceMemberId,
  spaceUserEntityId,
} from '@product/space-membership-shared/participation-ids';
import * as z from 'zod';
import {
  closeSession,
  memberId,
  spaceIdArgs,
  stopSpace,
} from './space-mutation-helpers';
import {
  readSpacePermissionRows,
  readSpacePermissionState,
} from './space-permission';
import { announceSpaceRoomMembership } from './space-withdrawal';
import { playerLeftEvent } from './telemetry';

function readLeaveSpaceAhead(
  tx: MutationDb,
  args: { readonly spaceId: string },
  auth?: MutationReadAheadAuth
): void {
  if (auth === undefined) return;
  const actorMemberId = resolveSpaceMemberId(auth.accountId ?? auth.actorId);
  void readSpacePermissionRows(tx, args.spaceId, actorMemberId);
}

function leaveSpacePrefetchTopics(
  args: { readonly spaceId: string },
  auth: MutationReadAheadAuth
) {
  const actorMemberId = resolveSpaceMemberId(auth.accountId ?? auth.actorId);
  return [
    {
      table: 'spaces_users',
      row: { space_id: args.spaceId, user_id: actorMemberId },
      dependsOnTables: ['friends_friendships'],
      match: (row: Readonly<Record<string, unknown>>) =>
        row['space_id'] === args.spaceId && row['user_id'] === actorMemberId,
    },
    {
      table: 'spaces_open_sessions',
      row: { space_id: args.spaceId, device_id: auth.deviceId },
      match: () => true,
    },
  ] as const;
}

async function departSpaceSeat(
  tx: Parameters<typeof closeSession>[0],
  env: Parameters<typeof closeSession>[1],
  spaceId: string
): Promise<void> {
  const now = env.now().toISOString();
  const actorMemberId = memberId(env);
  const membershipEventId = env.createId();
  await finishWriteWave(
    tx,
    settleAll([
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
    ])
  );
}

const leaveSpaceArgs = spaceIdArgs.extend({
  stopIfLastSeat: z.boolean().optional(),
  endIfLastSeat: z.boolean().optional(),
});

export const leaveSpaceMutation = defineMutation({
  name: 'leaveSpace',
  concerns: 'owner',
  sealsAtWrite: true,
  args: leaveSpaceArgs,
  readAhead: (tx, args, auth) => readLeaveSpaceAhead(tx, args, auth),
  prefetchTopics: (args, auth) => leaveSpacePrefetchTopics(args, auth),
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
      await stopSpace(tx, env, spaceId, { seal: true });
      return;
    }
    await departSpaceSeat(tx, env, spaceId);
  },
});
