import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationReadAheadAuth,
} from '@platform/sync-engine-shared/mutations-types';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';

import { resolveSpaceMemberId } from '@product/space-membership-shared/participation-ids';
import { isSpaceRowStopped } from '@product/space-membership-shared/space-participation-policy';
import { spaceIdArgs, stopSpace } from './space-mutation-helpers';
import {
  readSpacePermissionRows,
  requireSpacePermission,
} from './space-permission';

function readStopSpaceAhead(
  tx: MutationDb,
  args: { readonly spaceId: string },
  auth?: MutationReadAheadAuth
): void {
  if (auth === undefined) return;
  const actorMemberId = resolveSpaceMemberId(auth.accountId ?? auth.actorId);
  void readSpacePermissionRows(tx, args.spaceId, actorMemberId);
}

function stopSpacePrefetchTopics(
  args: { readonly spaceId: string },
  auth: MutationReadAheadAuth
) {
  const actorMemberId = resolveSpaceMemberId(auth.accountId ?? auth.actorId);
  return [
    {
      table: 'spaces',
      row: {
        id: args.spaceId,
        host_member_id: actorMemberId,
        host_account_id: auth.accountId,
        stopped_at: 'stopped',
        ended_at: 'stopped',
      },
      dependsOnTables: ['friends_friendships', 'spaces_users'],
      match: (row: Readonly<Record<string, unknown>>) =>
        row['id'] === args.spaceId && isSpaceRowStopped(row),
    },
    {
      table: 'spaces_open_sessions',
      row: { space_id: args.spaceId, device_id: auth.deviceId },
      match: () => true,
    },
  ] as const;
}

export const stopSpaceMutation = defineMutation({
  name: 'stopSpace',
  concerns: 'owner',
  sealsAtWrite: true,
  args: spaceIdArgs,
  readAhead: readStopSpaceAhead,
  prefetchTopics: stopSpacePrefetchTopics,
  async run({ tx, env }, { spaceId }) {
    await requireSpacePermission(tx, env, {
      spaceId,
      permission: PERMISSION.spacesStop,
      message: 'Only the host can stop this space.',
    });
    await stopSpace(tx, env, spaceId, { seal: true });
  },
});

export const endSpaceMutation = defineMutation({
  name: 'endSpace',
  concerns: 'owner',
  sealsAtWrite: true,
  args: stopSpaceMutation.args,
  readAhead: readStopSpaceAhead,
  prefetchTopics: stopSpacePrefetchTopics,
  run: stopSpaceMutation.run,
});
