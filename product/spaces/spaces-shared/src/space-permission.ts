import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import type {
  AppPermission,
  SpacePresenceRole,
} from '@product/permissions-shared/permission-catalog';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { isSpaceHostActor } from '@product/space-membership-shared/space-participation-policy';
import type { SpaceActor } from '@product/space-membership-shared/stored-space-presence';
import { memberId } from './space-mutation-helpers';

type SpacePermissionRow = {
  readonly host_id: string | null;
  readonly host_member_id: string | null;
  readonly host_account_id: string | null;
  readonly stopped_at: string | null;
  readonly ended_at: string | null;
  readonly deleted_at: string | null;
  readonly joined_id: string | null;
};

function spaceActorOf(env: MutationEnv): SpaceActor {
  return {
    memberId: memberId(env),
    accountId: env.accountId,
    deviceId: env.deviceId,
  };
}

function isLiveHostedSpace(row: SpacePermissionRow): boolean {
  return (
    row.deleted_at === null &&
    row.stopped_at === null &&
    row.ended_at === null &&
    row.host_id !== null &&
    row.host_id.length > 0
  );
}

function presenceOfSpaceRow(
  row: SpacePermissionRow,
  actor: SpaceActor
): SpacePresenceRole | null {
  if (!isLiveHostedSpace(row) || row.host_id === null) return null;
  const hosts = isSpaceHostActor({
    hostId: row.host_id,
    hostMemberId: row.host_member_id ?? row.host_account_id ?? row.host_id,
    hostAccountId: row.host_account_id,
    memberId: actor.memberId,
    accountId: actor.accountId,
    deviceId: actor.deviceId,
  });
  if (hosts) return 'host';
  return row.joined_id !== null && row.joined_id !== undefined ? 'guest' : null;
}

function isSpacePermissionRows(value: unknown): value is SpacePermissionRow[] {
  return Array.isArray(value);
}

export function readSpacePermissionRows(
  tx: MutationDb,
  spaceId: string,
  actorMemberId: string
): Promise<SpacePermissionRow[]> {
  return rememberRead(
    tx,
    `spaces:permission:${spaceId}:${actorMemberId}`,
    () =>
      tx.query(sql<SpacePermissionRow>`
        SELECT s.host_id, s.host_member_id, s.host_account_id,
               s.stopped_at, s.ended_at, s.deleted_at, su.id AS joined_id
        FROM spaces AS s
        LEFT JOIN spaces_users AS su
          ON su.id = ${spaceUserEntityId(spaceId, actorMemberId)}
          AND su.deleted_at IS NULL
          AND su.joined = ${true}
        WHERE s.id = ${spaceId}
        LIMIT 1
      `),
    isSpacePermissionRows
  );
}

export async function readSpacePermissionState(
  tx: MutationDb,
  env: MutationEnv,
  spaceId: string
): Promise<{
  readonly permissions: MutationPermissionSnapshot;
  readonly presence: SpacePresenceRole | null;
  readonly hostMemberId: string;
}> {
  const actor = spaceActorOf(env);
  const [rows, permissions] = await Promise.all([
    readSpacePermissionRows(tx, spaceId, actor.memberId),
    readMutationPermissionSnapshot({ tx, env }),
  ]);
  const space = rows[0];
  if (
    space === undefined ||
    space.host_id === null ||
    space.host_id.length === 0
  ) {
    throw new MutationError('SPACE_NOT_FOUND', 'Space not found.');
  }
  return {
    permissions,
    presence: presenceOfSpaceRow(space, actor),
    hostMemberId:
      space.host_member_id ?? space.host_account_id ?? space.host_id,
  };
}

async function decideSpacePermission(
  tx: MutationDb,
  env: MutationEnv,
  args: {
    readonly spaceId: string;
    readonly permission: AppPermission;
    readonly spaceInControl?: boolean;
  }
): Promise<ReturnType<typeof decideInMutationSnapshot>> {
  const { permissions, presence } = await readSpacePermissionState(
    tx,
    env,
    args.spaceId
  );
  return decideInMutationSnapshot(permissions, args.permission, {
    spacePresence: presence,
    spaceInControl: args.spaceInControl ?? true,
  });
}

export async function requireSpacePermission(
  tx: MutationDb,
  env: MutationEnv,
  args: {
    readonly spaceId: string;
    readonly permission: AppPermission;
    readonly spaceInControl?: boolean;
    readonly message: string;
  }
): Promise<void> {
  const decision = await decideSpacePermission(tx, env, args);
  if (!decision.allowed) {
    throw new MutationError('SPACE_PERMISSION_DENIED', args.message);
  }
}
