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
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import { followableId } from '@product/app-module-shared/followable-id';
import { readAccessConfig } from '@product/permissions-shared/read-access';
import {
  resolveSpaceMemberId,
  spaceUserEntityId,
} from '@product/space-membership-shared/participation-ids';
import * as z from 'zod';
import {
  type LiveHosted,
  readHostedLimitAccess,
  readLiveHostedSpaces,
  reconcileHostedLimit,
} from './reconcile-hosted-limit';
import { memberId, writeOpenSession } from './space-mutation-helpers';
import { changeSpaceRoomMembership, foundSpaceRoom } from './space-withdrawal';
import { spaceCreatedEvent } from './telemetry';

type SpaceOwnerRow = { readonly host_account_id: string };
type SeatRevisionRow = { readonly participation_revision: number };

function isArray<T>(value: unknown): value is T[] {
  return Array.isArray(value);
}

function readSpaceOwner(
  tx: MutationDb,
  spaceId: string
): Promise<SpaceOwnerRow[]> {
  return rememberRead(
    tx,
    `start-space:owner:${spaceId}`,
    () =>
      tx.query<SpaceOwnerRow>(sql`
        SELECT host_account_id
        FROM spaces
        WHERE id = ${spaceId} AND deleted_at IS NULL
        LIMIT 1
      `),
    isArray<SpaceOwnerRow>
  );
}

function readHostedSpacesCached(
  tx: MutationDb,
  spaceId: string,
  actorMemberId: string
): Promise<LiveHosted[]> {
  return rememberRead(
    tx,
    `start-space:hosted:${spaceId}:${actorMemberId}`,
    () => readLiveHostedSpaces(tx, { spaceId, memberId: actorMemberId }),
    isArray<LiveHosted>
  );
}

function readSeatRevision(
  tx: MutationDb,
  spaceId: string,
  actorMemberId: string
): Promise<SeatRevisionRow[]> {
  return rememberRead(
    tx,
    `start-space:seat:${spaceId}:${actorMemberId}`,
    () =>
      tx.query<SeatRevisionRow>(sql`
        SELECT participation_revision
        FROM spaces_users
        WHERE space_id = ${spaceId} AND user_id = ${actorMemberId}
        LIMIT 1
      `),
    isArray<SeatRevisionRow>
  );
}

function authMemberId(auth: MutationReadAheadAuth): string {
  return resolveSpaceMemberId(auth.accountId ?? auth.actorId);
}

function readStartSpaceAhead(
  tx: MutationDb,
  args: { readonly spaceId: string },
  auth?: MutationReadAheadAuth
): void {
  void readSpaceOwner(tx, args.spaceId);
  void readAccessConfig(tx).catch(() => undefined);
  if (auth === undefined) return;
  const actorMemberId = authMemberId(auth);
  void readHostedSpacesCached(tx, args.spaceId, actorMemberId);
  void readSeatRevision(tx, args.spaceId, actorMemberId);
}

function startSpacePrefetchTopics(
  args: { readonly spaceId: string },
  auth: MutationReadAheadAuth
) {
  const actorMemberId = authMemberId(auth);
  return [
    {
      table: 'spaces',
      row: {
        id: args.spaceId,
        host_member_id: actorMemberId,
        host_account_id: auth.accountId,
        stopped_at: null,
        ended_at: null,
      },
      dependsOnTables: ['friends_friendships'],
      match: (row: Readonly<Record<string, unknown>>) =>
        row['id'] === args.spaceId &&
        row['stopped_at'] == null &&
        row['ended_at'] == null,
    },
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

function assertSpaceUnclaimed(
  owner: string | undefined,
  actorAccountId: string | null
): void {
  if (owner !== undefined && owner !== actorAccountId) {
    throw new MutationError(
      'SPACE_TAKEN',
      'This space already belongs to another account.'
    );
  }
}

async function insertSpaceRow(
  ctx: MutationCtx,
  row: {
    readonly spaceId: string;
    readonly actorMemberId: string;
    readonly now: string;
    readonly hostingLimitReached: boolean;
  }
): Promise<void> {
  const { tx, env } = ctx;
  const { spaceId, actorMemberId, now, hostingLimitReached } = row;
  await tx.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id, visibility, discoverable,
      created_at, stopped_at, ended_at, hosting_limit_reached
    )
    VALUES (
      ${spaceId}, ${env.deviceId}, ${actorMemberId}, ${env.accountId}, ${'public'}, ${false},
      ${now}, ${null}, ${null}, ${hostingLimitReached}
    )
    ON CONFLICT (id) DO NOTHING
  `);
}

async function insertHostSeat(
  ctx: MutationCtx,
  spaceId: string,
  actorMemberId: string,
  now: string
): Promise<void> {
  const { tx, env } = ctx;
  await tx.run(sql`
    INSERT INTO spaces_users (
      id, space_id, user_id, created_at, created_by_account_id, joined, participation_revision, deleted_at
    )
    VALUES (
      ${spaceUserEntityId(spaceId, actorMemberId)}, ${spaceId},
      ${actorMemberId}, ${now}, ${env.accountId}, ${true}, ${0}, ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      deleted_at = NULL,
      joined = ${true},
      created_at = excluded.created_at,
      created_by_account_id = excluded.created_by_account_id
  `);
}

function readStartSpaceState(
  ctx: MutationCtx,
  spaceId: string,
  actorMemberId: string
) {
  return Promise.all([
    readSpaceOwner(ctx.tx, spaceId),
    readHostedSpacesCached(ctx.tx, spaceId, actorMemberId),
    readSeatRevision(ctx.tx, spaceId, actorMemberId),
    readHostedLimitAccess(ctx.tx, ctx.env),
  ]);
}

export const startSpaceMutation = defineMutation({
  name: 'startSpace',
  concerns: 'owner',
  sealsAtWrite: true,
  args: z.object({ spaceId: followableId }),
  readAhead: readStartSpaceAhead,
  prefetchTopics: startSpacePrefetchTopics,
  async run({ tx, env }, { spaceId }) {
    const actorAccountId = env.accountId;
    const actorMemberId = memberId(env);
    const now = (env.serverNow ?? env.now)().toISOString();
    const [existing, others, seats, access] = await readStartSpaceState(
      { tx, env },
      spaceId,
      actorMemberId
    );
    const owner = existing[0]?.host_account_id;
    assertSpaceUnclaimed(owner, actorAccountId);
    const outcome = await reconcileHostedLimit(tx, env, {
      spaceId,
      memberId: actorMemberId,
      now,
      others,
      access,
    });
    const revision = seats[0]?.participation_revision ?? 0;
    const writes = settleAll([
      insertSpaceRow(
        { tx, env },
        {
          spaceId,
          actorMemberId,
          now,
          hostingLimitReached: outcome === 'collapsed',
        }
      ),
      insertHostSeat({ tx, env }, spaceId, actorMemberId, now),
      owner === undefined
        ? foundSpaceRoom({ tx, env }, spaceId, actorMemberId)
        : changeSpaceRoomMembership(
            { tx, env },
            spaceId,
            'joined',
            actorMemberId
          ),
      writeOpenSession(tx, env, {
        spaceId,
        joinAnnounced: true,
        revision,
      }),
      owner === undefined
        ? spaceCreatedEvent.record(
            { tx, env },
            {
              id: spaceId,
              attributes: { 'space.id': spaceId, 'subject.id': env.actorId },
            }
          )
        : null,
    ]);
    await (owner === undefined && outcome !== 'collapsed'
      ? finishWriteWave(tx, writes)
      : writes);
  },
});

export const createSpaceMutation = defineMutation({
  name: 'createSpace',
  concerns: 'owner',
  sealsAtWrite: true,
  args: startSpaceMutation.args,
  readAhead: readStartSpaceAhead,
  prefetchTopics: startSpacePrefetchTopics,
  run: startSpaceMutation.run,
});
