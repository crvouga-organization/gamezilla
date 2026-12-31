import { settleAll } from '@platform/async-shared/settle-all';
import sql from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationCtx,
  MutationDb,
  MutationReadAheadAuth,
  TopicPrefetchRow,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import type { TopicMapCtx } from '@platform/sync-engine-shared/topic-map';
import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import {
  PERMISSION,
  type SpacePresenceRole,
} from '@product/permissions-shared/permission-catalog';
import {
  resolveSpaceMemberId,
  spaceUserEntityId,
} from '@product/space-membership-shared/participation-ids';
import { isSpaceStopped } from '@product/space-membership-shared/space-participation-policy';
import { visibleHostSql } from './host-block-sql';
import {
  getSpaceHost,
  isHost,
  memberId,
  spaceIdArgs,
  writeOpenSession,
} from './space-mutation-helpers';
import { announceSpaceRoomMembership } from './space-withdrawal';
import { areSpaceFriends } from './stored-space-join-scope';
import { playerJoinedEvent } from './telemetry';

type SpaceHost = Awaited<ReturnType<typeof getSpaceHost>>;

type ExistingSeat = {
  readonly id: string | null;
  readonly visible: number;
  readonly participation_revision: number;
  readonly joined: boolean | number;
  readonly deleted_at: string | null;
};

function isExistingSeats(value: unknown): value is ExistingSeat[] {
  return Array.isArray(value);
}

function readExistingSeatCached(
  tx: MutationDb,
  seatId: string,
  spaceId: string,
  actor: string
): Promise<ExistingSeat[]> {
  return rememberRead(
    tx,
    `join-space:seat:${seatId}`,
    () =>
      tx.query(sql<ExistingSeat>`
        SELECT su.id, su.participation_revision, su.joined, su.deleted_at,
        CASE WHEN ${visibleHostSql(actor)} THEN 1 ELSE 0 END AS visible
        FROM spaces AS s LEFT JOIN spaces_users AS su ON su.id = ${seatId}
        WHERE s.id = ${spaceId}
        LIMIT 1
      `),
    isExistingSeats
  );
}

function joinSpacePrefetchTopics(
  args: { readonly spaceId: string },
  ctx: TopicMapCtx
): readonly TopicPrefetchRow[] {
  const actorId = ctx.accountId ?? ctx.actorId;
  if (actorId.length === 0) return [];
  const actorMemberId = resolveSpaceMemberId(actorId);
  return [
    {
      table: 'spaces_users',
      row: { space_id: args.spaceId, user_id: actorMemberId },
      dependsOnTables: ['friends_friendships'],
      match: (row) =>
        row['space_id'] === args.spaceId && row['user_id'] === actorMemberId,
    },
    {
      table: 'spaces_open_sessions',
      row: { space_id: args.spaceId, device_id: ctx.deviceId },
      match: () => true,
    },
  ];
}

function readJoinSpaceAhead(
  tx: MutationDb,
  args: { readonly spaceId: string },
  auth: MutationReadAheadAuth | undefined
): void {
  void getSpaceHost(tx, args.spaceId).catch(() => undefined);
  if (auth === undefined) return;
  const actorId = auth.accountId ?? auth.actorId;
  if (actorId.length === 0) return;
  const seatId = spaceUserEntityId(args.spaceId, resolveSpaceMemberId(actorId));
  void readExistingSeatCached(tx, seatId, args.spaceId, actorId);
}

function assertSpaceNotStopped(row: SpaceHost): void {
  if (isSpaceStopped(row)) {
    throw new MutationError('SPACE_STOPPED', 'This space has stopped.');
  }
}

function joinPresence(
  ctx: MutationCtx,
  row: SpaceHost,
  existing: ExistingSeat | undefined
): SpacePresenceRole | null {
  if (row.deleted_at !== null || isSpaceStopped(row)) return null;
  if (isHost(ctx.env, row)) return 'host';
  if (
    existing !== undefined &&
    existing.deleted_at === null &&
    existing.joined
  ) {
    return 'guest';
  }
  return null;
}

async function assertMayJoin(
  ctx: MutationCtx,
  input: {
    readonly row: SpaceHost;
    readonly existing: ExistingSeat | undefined;
    readonly actorMemberId: string;
    readonly permissions: MutationPermissionSnapshot;
  }
): Promise<void> {
  const { row, existing, actorMemberId, permissions } = input;
  if (row.deleted_at !== null) {
    throw new MutationError(
      'SPACE_VISIBILITY_DENIED',
      'Not allowed to join this space.'
    );
  }
  const spacePresence = joinPresence(ctx, row, existing);
  const visibility = row.visibility ?? 'private';
  const listed = existing !== undefined && existing.deleted_at === null;
  const decide = (friendOfHost: boolean) =>
    decideInMutationSnapshot(permissions, PERMISSION.spacesJoin, {
      spacePresence,
      spaceAdmission: { visibility, listed, friendOfHost },
    });
  const withoutFriend = decide(false);
  const withFriend = decide(true);
  const decision =
    withoutFriend.allowed === withFriend.allowed
      ? withoutFriend
      : decide(
          await areSpaceFriends(ctx.tx, {
            viewerMemberId: actorMemberId,
            hostAccountId: row.host_account_id,
            hostMemberId: row.host_member_id,
          })
        );
  if (!decision.allowed) {
    throw new MutationError(
      'SPACE_VISIBILITY_DENIED',
      'Not allowed to join this space.'
    );
  }
}

async function registerParticipant(
  ctx: MutationCtx,
  spaceId: string,
  participantEntityId: string,
  actorMemberId: string
): Promise<void> {
  const now = ctx.env.now().toISOString();
  await ctx.tx.run(sql`
    INSERT INTO spaces_users (
      id, space_id, user_id, created_at, created_by_account_id, joined, participation_revision, deleted_at
    )
    VALUES (
      ${participantEntityId}, ${spaceId}, ${actorMemberId}, ${now}, ${ctx.env.accountId}, ${true}, ${0}, ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      deleted_at = NULL,
      joined = ${true},
      created_at = excluded.created_at,
      created_by_account_id = excluded.created_by_account_id
  `);
}

async function transferHostIfHosting(
  ctx: MutationCtx,
  row: SpaceHost,
  spaceId: string,
  actorMemberId: string
): Promise<void> {
  const actorAccountId = ctx.env.accountId;
  if (!isHost(ctx.env, row)) return;
  if (
    row.host_member_id === actorMemberId &&
    row.host_account_id === actorAccountId
  ) {
    return;
  }
  await ctx.tx.run(sql`
    UPDATE spaces
    SET host_member_id = ${actorMemberId}, host_account_id = ${actorAccountId}
    WHERE id = ${spaceId}
  `);
}

export const joinSpaceMutation = defineMutation({
  name: 'joinSpace',
  sealsAtWrite: true,
  args: spaceIdArgs,
  pendingUx: 'pending',
  readAhead: readJoinSpaceAhead,
  prefetchTopics: joinSpacePrefetchTopics,
  async run(ctx, { spaceId }) {
    const { tx, env } = ctx;
    const actorMemberId = memberId(env);
    const id = spaceUserEntityId(spaceId, actorMemberId);
    const [row, present, permissions] = await Promise.all([
      getSpaceHost(tx, spaceId),
      readExistingSeatCached(tx, id, spaceId, actorMemberId),
      readMutationPermissionSnapshot(ctx),
    ]);
    assertSpaceNotStopped(row);
    if (present[0]?.visible !== 1)
      throw new MutationError(
        'SPACE_VISIBILITY_DENIED',
        'Not allowed to join this space.'
      );
    const existing = present[0].id === null ? undefined : present[0];
    const alreadyParticipant =
      existing !== undefined && existing.deleted_at === null;
    const participationRevision = existing?.participation_revision ?? 0;
    await assertMayJoin(ctx, { row, existing, actorMemberId, permissions });
    const membershipEventId = env.createId();
    const writes: Promise<unknown>[] = [
      alreadyParticipant
        ? tx.run(
            sql`UPDATE spaces_users SET joined = ${true} WHERE id = ${id} AND deleted_at IS NULL`
          )
        : registerParticipant(ctx, spaceId, id, actorMemberId),
      transferHostIfHosting(ctx, row, spaceId, actorMemberId),
      announceSpaceRoomMembership(
        { tx, env },
        {
          id: membershipEventId,
          spaceId,
          change: 'joined',
          memberId: actorMemberId,
        }
      ),
      writeOpenSession(tx, env, {
        spaceId,
        joinAnnounced: false,
        revision: participationRevision,
      }),
    ];
    if (!alreadyParticipant)
      writes.push(
        playerJoinedEvent.record(
          { tx, env },
          {
            id: membershipEventId,
            attributes: { 'space.id': spaceId, 'subject.id': env.actorId },
          }
        )
      );
    await finishWriteWave(tx, settleAll(writes));
  },
});
