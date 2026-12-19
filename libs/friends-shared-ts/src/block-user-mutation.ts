import { contentRulesIn } from '@libs/moderation-shared-ts/mutation-content';
import { removeItem, violatesPolicy } from './report-removal';
import { reportEvidence, reportReason, reportTarget } from './report-target';

export type { ReportReason } from './report-target';

import { lockOwners } from '@pkgs/matchmaking-sql-shared-ts/owner-repository';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import { friendsActor } from './friends-actor';
import { FRIENDS_SELF } from './friends-mutation-codes';
import { BlockChanged, FriendRequestClosed } from './friends-outbox-messages';
import { FriendshipRepository } from './friendship-repository';

async function cancelPendingRequests(args: {
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly actor: string;
  readonly other: string;
  readonly now: string;
}): Promise<void> {
  const { tx, env, actor, other, now } = args;
  const pending = await tx.query(
    sql<{ readonly id: string; readonly to_user_id: string }>`
    SELECT id, to_user_id FROM friends_requests
    WHERE status = 'pending'
      AND (
        (from_user_id = ${actor} AND to_user_id = ${other})
        OR (from_user_id = ${other} AND to_user_id = ${actor})
      )
  `
  );
  await tx.run(sql`
    UPDATE friends_requests
    SET status = 'cancelled', updated_at = ${now}, responded_at = ${now}
    WHERE status = 'pending'
      AND (
        (from_user_id = ${actor} AND to_user_id = ${other})
        OR (from_user_id = ${other} AND to_user_id = ${actor})
      )
  `);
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
}

export const blockUserMutation = defineMutation({
  name: 'blockUser',
  args: z.object({
    userId: z.string().min(1),
    blockId: z.string().min(1),
    report: reportReason.optional(),
    target: reportTarget.optional(),
  }),
  async run({ tx, env }, { userId, blockId, report, target }) {
    const actor = await friendsActor(tx, env);
    if (env.serverNow !== undefined)
      await lockOwners(tx, [actor, userId], env.serverNow().toISOString());
    if (actor === userId) {
      throw new MutationError(FRIENDS_SELF, 'Cannot block yourself.');
    }
    const now = (env.serverNow ?? env.now)().toISOString();
    if (report !== undefined && env.serverNow !== undefined) {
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
      const rules = contentRulesIn(env);
      if (violatesPolicy(item, rules)) {
        await removeItem(
          tx,
          {
            subject_id: userId,
            target_kind: item.kind,
            target_id: item.id,
            evidence: item.label,
          },
          now,
          rules
        );
        await tx.run(sql`UPDATE friends_reports SET decision='remove', reviewed_at=${now}, evidence=NULL, detail=NULL, review_key=NULL
        WHERE subject_id=${userId} AND target_kind=${item.kind} AND target_id=${item.id} AND decision IS NULL`);
      }
    }
    await new FriendshipRepository(tx).softDelete(actor, userId, now);
    await cancelPendingRequests({ tx, env, actor, other: userId, now });
    await tx.run(sql`
      INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, deleted_at)
      VALUES (${blockId}, ${actor}, ${userId}, ${now}, ${null})
      ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET
        deleted_at = NULL,
        created_at = excluded.created_at
    `);
    await new Outbox({ tx, env }).send({
      id: `friends.outbox/block-changed:${env.createId()}`,
      message: BlockChanged({ blockerId: actor, blockedId: userId }),
    });
  },
});
