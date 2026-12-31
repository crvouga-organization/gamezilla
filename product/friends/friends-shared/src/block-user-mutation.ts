import { readMutationPermissionSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import { reportEvidence, reportReason, reportTarget } from './report-target';

export type { ReportReason } from './report-target';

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
import * as z from 'zod';
import { requireFriendsUseInSnapshot } from './friends-actor';
import { FRIENDS_SELF } from './friends-mutation-codes';
import { BlockChanged, FriendRequestClosed } from './friends-outbox-messages';
import { FriendshipRepository } from './friendship-repository';

type PendingRequestRow = {
  readonly id: string;
  readonly to_user_id: string;
};

async function readPendingRequests(
  tx: MutationDb,
  actor: string,
  other: string
): Promise<readonly PendingRequestRow[]> {
  return tx.query(
    sql<PendingRequestRow>`
    SELECT id, to_user_id FROM friends_requests
    WHERE status = 'pending'
      AND (
        (from_user_id = ${actor} AND to_user_id = ${other})
        OR (from_user_id = ${other} AND to_user_id = ${actor})
      )
  `
  );
}

async function sendBlockOutboxEvents(args: {
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly actor: string;
  readonly other: string;
  readonly pending: readonly PendingRequestRow[];
}): Promise<void> {
  const { tx, env, actor, other, pending } = args;
  const outbox = new Outbox({ tx, env });
  for (const row of pending) {
    await outbox.send({
      id: `friends.outbox/request-closed:${row.id}`,
      message: FriendRequestClosed({
        requestId: row.id,
        toUserId: row.to_user_id,
      }),
    });
  }
  await outbox.send({
    id: `friends.outbox/block-changed:${env.createId()}`,
    message: BlockChanged({ blockerId: actor, blockedId: other }),
  });
}

async function recordServerReport(args: {
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly actor: string;
  readonly userId: string;
  readonly now: string;
  readonly report: z.infer<typeof reportReason>;
  readonly target: z.infer<typeof reportTarget> | undefined;
}): Promise<void> {
  const { tx, env, actor, userId, now, report, target } = args;
  const item = await reportEvidence(tx, userId, target);
  const cutoff = new Date(Date.parse(now) - 86400000).toISOString();
  const weekAgo = new Date(Date.parse(now) - 7 * 86400000).toISOString();
  const recent = await tx.query(
    sql<{
      id: string;
    }>`SELECT id FROM friends_reports WHERE reporter_id=${actor} AND created_at >= ${cutoff} ORDER BY id LIMIT 30`
  );
  if (recent.length >= 30)
    throw new MutationError(
      'REPORT_LIMIT',
      'Daily report limit reached. You can still block this player.'
    );
  await tx.run(sql`
    INSERT INTO friends_reports (id, reporter_id, subject_id, reason,target_kind,target_id,evidence,detail,review_key,created_at, updated_at)
    VALUES (${env.createId()}, ${actor}, ${userId}, ${report},${item.kind},${item.id},${item.label},${item.detail},${env.createId()}, ${now}, ${now})
    ON CONFLICT (reporter_id, subject_id,target_kind,target_id) DO UPDATE SET created_at=CASE WHEN friends_reports.decision IS NULL THEN friends_reports.created_at ELSE excluded.created_at END, reason = excluded.reason, updated_at = excluded.updated_at, evidence=excluded.evidence, detail=excluded.detail, review_key=excluded.review_key,decision=NULL,reviewed_at=NULL
    WHERE friends_reports.decision IS NULL OR (friends_reports.decision <> 'restrict' AND friends_reports.reviewed_at < ${cutoff}) OR friends_reports.reviewed_at < ${weekAgo}
  `);
}

async function applyBlockWrites(args: {
  readonly tx: MutationDb;
  readonly repo: FriendshipRepository;
  readonly friendshipId: string | null;
  readonly pending: readonly PendingRequestRow[];
  readonly blockId: string;
  readonly actor: string;
  readonly userId: string;
  readonly now: string;
}): Promise<void> {
  const { tx, repo, friendshipId, pending, blockId, actor, userId, now } = args;
  const writes: Promise<unknown>[] = [];
  if (friendshipId !== null) {
    writes.push(repo.softDeleteById(friendshipId, now));
  }
  for (const row of pending) {
    writes.push(
      tx.run(sql`
        UPDATE friends_requests
        SET status = 'cancelled', updated_at = ${now}, responded_at = ${now}
        WHERE id = ${row.id} AND status = 'pending'
      `)
    );
  }
  writes.push(
    tx.run(sql`
      INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, deleted_at)
      VALUES (${blockId}, ${actor}, ${userId}, ${now}, ${null})
      ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET
        deleted_at = NULL,
        created_at = excluded.created_at
    `)
  );
  await Promise.all(writes);
}

async function existingBlockId(tx: MutationDb, actor: string, other: string) {
  const rows = await tx.query(sql<{ readonly id: string }>`
    SELECT id FROM friends_blocks
    WHERE blocker_id = ${actor} AND blocked_id = ${other}
    LIMIT 1
  `);
  return rows[0]?.id;
}

async function readBlockContext({
  tx,
  env,
  userId,
  now,
  reportOnly,
}: {
  tx: MutationDb;
  env: MutationEnv;
  userId: string;
  now: string;
  reportOnly: boolean;
}) {
  const changing = env.actorId !== userId && !reportOnly;
  if (env.serverNow !== undefined && changing) {
    await lockOwners(tx, [env.actorId, userId], now);
  }
  const repo = new FriendshipRepository(tx);
  const [permissions, friendshipId, pending, localBlockId] = await Promise.all([
    readMutationPermissionSnapshot({ tx, env }),
    !changing
      ? Promise.resolve<string | null>(null)
      : repo.findId(env.actorId, userId),
    !changing
      ? Promise.resolve<readonly PendingRequestRow[]>([])
      : readPendingRequests(tx, env.actorId, userId),
    changing && env.serverNow === undefined
      ? existingBlockId(tx, env.actorId, userId)
      : undefined,
  ]);
  return { repo, permissions, friendshipId, pending, localBlockId };
}

export const blockUserMutation = defineMutation({
  name: 'blockUser',
  args: z.union([
    z.strictObject({
      userId: followableId,
      blockId: z.string().min(1),
      report: reportReason.optional(),
      target: reportTarget.optional(),
    }),
    z.strictObject({
      userId: followableId,
      report: reportReason,
      reportOnly: z.literal(true),
    }),
  ]),
  constraintErrors: {
    friends_blocks_pkey: {
      code: 'FRIENDS_BLOCK_ID_REUSED',
      message: 'This block identity is already used. Block this player again.',
    },
  },
  async run({ tx, env }, args) {
    const { userId, report } = args;
    const reportOnly = 'reportOnly' in args;
    const now = (env.serverNow ?? env.now)().toISOString();
    const { repo, permissions, friendshipId, pending, localBlockId } =
      await readBlockContext({ tx, env, userId, now, reportOnly });
    const actor = requireFriendsUseInSnapshot(permissions, env);
    if (actor === userId) {
      throw new MutationError(FRIENDS_SELF, 'Cannot block yourself.');
    }
    if (report !== undefined && env.serverNow !== undefined) {
      await recordServerReport({
        tx,
        env,
        actor,
        userId,
        now,
        report,
        target: reportOnly ? undefined : args.target,
      });
    }
    if (reportOnly) return;
    await applyBlockWrites({
      tx,
      repo,
      friendshipId,
      pending,
      blockId: localBlockId ?? args.blockId,
      actor,
      userId,
      now,
    });
    if (env.serverNow !== undefined) {
      await sendBlockOutboxEvents({ tx, env, actor, other: userId, pending });
    }
  },
});
