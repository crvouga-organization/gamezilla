import { lockOwners } from '@platform/matchmaking-sql-shared/owner-repository';
import { Outbox } from '@platform/outbox-shared/outbox';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { followableId } from '@product/app-module-shared/followable-id';
import {
  type PersonScope,
  readPersonScope,
} from '@product/permissions-shared/access-scope';
import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { contactRestricted } from './contact-restriction';
import { requireFriendsUseInSnapshot } from './friends-actor';
import {
  FRIEND_REQUEST_RESEND_COOLDOWN_MS,
  FRIENDS_ALREADY_FRIENDS,
  FRIENDS_BLOCKED,
  FRIENDS_COOLDOWN,
  FRIENDS_REQUEST_EXISTS,
  FRIENDS_REQUESTS_DISABLED,
  FRIENDS_SELF,
} from './friends-mutation-codes';
import { FriendRequestSent } from './friends-outbox-messages';
import { FriendshipRepository } from './friendship-repository';

type FriendRequestRow = {
  readonly id: string;
  readonly from_user_id: string;
  readonly to_user_id: string;
  readonly status: string;
  readonly responded_at: string | null;
};

function resendCooldownActive(respondedAt: string, now: Date): boolean {
  const respondedMs = Date.parse(respondedAt);
  if (!Number.isFinite(respondedMs)) return false;
  return now.getTime() - respondedMs < FRIEND_REQUEST_RESEND_COOLDOWN_MS;
}

async function hasPendingRequest(
  tx: MutationDb,
  fromUserId: string,
  toUserId: string
): Promise<boolean> {
  const rows = await tx.query(sql<{ readonly id: string }>`
    SELECT id FROM friends_requests
    WHERE from_user_id = ${fromUserId}
      AND to_user_id = ${toUserId}
      AND status = 'pending'
      AND deleted_at IS NULL
    ORDER BY id ASC
    LIMIT 1
  `);
  return rows.length > 0;
}

async function latestDeclinedRequest(
  tx: MutationDb,
  fromUserId: string,
  toUserId: string
): Promise<FriendRequestRow | undefined> {
  const rows = await tx.query(sql<FriendRequestRow>`
    SELECT id, from_user_id, to_user_id, status, responded_at
    FROM friends_requests
    WHERE from_user_id = ${fromUserId}
      AND to_user_id = ${toUserId}
      AND status = 'declined'
    ORDER BY updated_at DESC, id ASC LIMIT 1
  `);
  return rows[0];
}

function assertReachable(
  permissions: MutationPermissionSnapshot,
  person: PersonScope
): void {
  const decision = decideInMutationSnapshot(
    permissions,
    PERMISSION.friendsSendRequest,
    { person }
  );
  if (decision.allowed) return;
  if (decision.reason === 'restricted') {
    throw new MutationError(FRIENDS_BLOCKED, 'You cannot send this request.');
  }
  throw new MutationError(
    FRIENDS_REQUESTS_DISABLED,
    'This person is not accepting friend requests from you.'
  );
}

async function readSendValidationState(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  fromUserId: string,
  toUserId: string
) {
  const { tx } = ctx;
  const self = fromUserId === toUserId;
  const [
    permissions,
    alreadyFriends,
    person,
    outgoingPending,
    incomingPending,
    declined,
  ] = await Promise.all([
    readMutationPermissionSnapshot(ctx),
    self
      ? Promise.resolve(false)
      : new FriendshipRepository(tx).exists(fromUserId, toUserId),
    self
      ? Promise.resolve<PersonScope | null>(null)
      : readPersonScope(tx, { viewerId: fromUserId, targetId: toUserId }),
    self ? Promise.resolve(false) : hasPendingRequest(tx, fromUserId, toUserId),
    self ? Promise.resolve(false) : hasPendingRequest(tx, toUserId, fromUserId),
    self
      ? Promise.resolve<FriendRequestRow | undefined>(undefined)
      : latestDeclinedRequest(tx, fromUserId, toUserId),
  ]);
  return {
    permissions,
    alreadyFriends,
    person,
    outgoingPending,
    incomingPending,
    declined,
  };
}

function validateSendState(
  state: Awaited<ReturnType<typeof readSendValidationState>>,
  env: Pick<MutationEnv, 'actorId'>,
  toUserId: string,
  now: Date
): boolean {
  const fromUserId = requireFriendsUseInSnapshot(state.permissions, env);
  if (fromUserId === toUserId) {
    throw new MutationError(
      FRIENDS_SELF,
      'Cannot send a friend request to yourself.'
    );
  }
  if (state.alreadyFriends) {
    throw new MutationError(
      FRIENDS_ALREADY_FRIENDS,
      'You are already friends.'
    );
  }
  if (state.person !== null) assertReachable(state.permissions, state.person);
  if (state.outgoingPending) return false;
  if (state.incomingPending) {
    throw new MutationError(
      FRIENDS_REQUEST_EXISTS,
      'A request already exists.'
    );
  }
  if (
    state.declined?.responded_at !== null &&
    state.declined?.responded_at !== undefined &&
    resendCooldownActive(state.declined.responded_at, now)
  ) {
    throw new MutationError(
      FRIENDS_COOLDOWN,
      'Please wait before trying again.'
    );
  }
  return true;
}

async function supersedeDuplicateRequest(
  tx: MutationDb,
  args: {
    readonly requestId: string;
    readonly fromUserId: string;
    readonly toUserId: string;
    readonly now: string;
  }
): Promise<void> {
  await tx.run(sql`
    INSERT INTO friends_requests (
      id, from_user_id, to_user_id, status, created_at, updated_at,
      responded_at
    ) VALUES (
      ${args.requestId}, ${args.fromUserId}, ${args.toUserId}, 'cancelled',
      ${args.now}, ${args.now}, ${args.now}
    )
    ON CONFLICT (id) DO NOTHING
  `);
}

async function checkRequestLimits(
  tx: MutationDb,
  fromUserId: string,
  nowDate: Date
) {
  const since = new Date(
    nowDate.getTime() - FRIEND_REQUEST_RESEND_COOLDOWN_MS
  ).toISOString();
  const weekAgo = new Date(nowDate.getTime() - 7 * 86400000).toISOString();
  const [restriction, recent] = await Promise.all([
    tx.query(
      sql<{
        restricted: number;
      }>`SELECT 1 AS restricted WHERE ${contactRestricted(sql`${fromUserId}`, weekAgo)}`
    ),
    tx.query(sql<{ id: string }>`
      SELECT id FROM friends_requests WHERE from_user_id = ${fromUserId}
      AND created_at >= ${since} ORDER BY id LIMIT 20
    `),
  ]);
  if (restriction.length)
    throw new MutationError(
      FRIENDS_REQUESTS_DISABLED,
      'Friend requests temporarily disabled.'
    );
  if (recent.length >= 20)
    throw new MutationError(FRIENDS_COOLDOWN, 'Daily request limit reached.');
}

export const sendFriendRequestMutation = defineMutation({
  name: 'sendFriendRequest',
  pendingUx: 'local',
  args: z.object({
    requestId: z.string().min(1),
    toUserId: followableId,
  }),
  async run({ tx, env }, { requestId, toUserId }) {
    const fromUserId = env.actorId;
    const nowDate = (env.serverNow ?? env.now)();
    if (env.serverNow !== undefined && fromUserId !== toUserId) {
      await lockOwners(tx, [fromUserId, toUserId], nowDate.toISOString());
    }
    const state = await readSendValidationState(
      { tx, env },
      fromUserId,
      toUserId
    );
    if (!validateSendState(state, env, toUserId, nowDate)) {
      await supersedeDuplicateRequest(tx, {
        requestId,
        fromUserId,
        toUserId,
        now: nowDate.toISOString(),
      });
      return;
    }
    if (env.serverNow !== undefined) {
      await checkRequestLimits(tx, fromUserId, nowDate);
    }
    const now = nowDate.toISOString();
    await tx.run(sql`
      INSERT INTO friends_requests (
        id, from_user_id, to_user_id, status, created_at, updated_at
      ) VALUES (
        ${requestId}, ${fromUserId}, ${toUserId}, 'pending', ${now}, ${now}
      )
      ON CONFLICT (id) DO NOTHING
    `);
    if (env.serverNow !== undefined) {
      await new Outbox({ tx, env }).send({
        id: `friends.outbox/request-sent:${requestId}`,
        message: FriendRequestSent({
          requestId,
          fromUserId,
          toUserId,
        }),
      });
    }
  },
});
