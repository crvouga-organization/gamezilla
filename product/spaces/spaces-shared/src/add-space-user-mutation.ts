import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { followableId } from '@product/app-module-shared/followable-id';
import {
  type PersonScope,
  readPersonScope,
} from '@product/permissions-shared/access-scope';
import {
  decideInMutationSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { spaceIdArgs } from './space-mutation-helpers';
import { readSpacePermissionState } from './space-permission';

type SpaceInvite = {
  readonly spaceId: string;
  readonly userId: string;
  readonly invitedBy: string;
};

const inviteMessages = createMessageNamespace('space', 'invite');

function isSpaceInvite(value: unknown): value is SpaceInvite {
  return (
    isPlainRecord(value) &&
    typeof value['spaceId'] === 'string' &&
    typeof value['userId'] === 'string' &&
    typeof value['invitedBy'] === 'string'
  );
}

export const spaceInviteSent = inviteMessages('sent', isSpaceInvite);

export function spaceInviteNoticeSource(spaceId: string) {
  return { namespace: 'spaces', type: 'invite', id: spaceId } as const;
}

async function sendSpaceInvite(
  ctx: MutationCtx,
  invite: SpaceInvite
): Promise<void> {
  if (ctx.env.serverNow === undefined) return;
  await new Outbox(ctx).send({
    id: ctx.env.createId(),
    message: spaceInviteSent(invite),
  });
}

export const addSpaceUserMutation = defineMutation({
  name: 'addSpaceUser',
  args: spaceIdArgs.extend({ userId: followableId }),
  async run(ctx, { spaceId, userId }) {
    const { tx, env } = ctx;
    const [spaceState, person] = await Promise.all([
      readSpacePermissionState(tx, env, spaceId),
      userId === env.accountId
        ? Promise.resolve<PersonScope | null>(null)
        : readPersonScope(tx, {
            viewerId: env.actorId,
            targetId: userId,
          }),
    ]);
    const manageDecision = decideInMutationSnapshot(
      spaceState.permissions,
      PERMISSION.spacesManageMembers,
      { spacePresence: spaceState.presence }
    );
    if (!manageDecision.allowed) {
      throw new MutationError(
        'SPACE_PERMISSION_DENIED',
        'Only the host can manage space users.'
      );
    }
    if (userId === env.accountId) {
      throw new MutationError(
        'SPACE_INVALID_INPUT',
        'Host is already a space user.'
      );
    }
    if (person !== null) {
      requireInMutationSnapshot(
        spaceState.permissions,
        PERMISSION.spacesInviteUser,
        { person }
      );
    }
    const id = spaceUserEntityId(spaceId, userId);
    const now = env.now().toISOString();
    await Promise.all([
      tx.run(sql`
        INSERT INTO spaces_users (
          id, space_id, user_id, created_at, created_by_account_id, joined, participation_revision, deleted_at
        )
        VALUES (${id}, ${spaceId}, ${userId}, ${now}, ${env.accountId}, ${false}, ${0}, ${null})
        ON CONFLICT (id) DO UPDATE SET
          joined = CASE WHEN spaces_users.deleted_at IS NULL THEN spaces_users.joined ELSE ${false} END,
          deleted_at = NULL,
          created_at = excluded.created_at,
          created_by_account_id = excluded.created_by_account_id
      `),
      person?.relation === 'friend'
        ? sendSpaceInvite(ctx, { spaceId, userId, invitedBy: env.actorId })
        : undefined,
    ]);
  },
});
