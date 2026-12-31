import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { Notifications } from '@product/notifications-server/notifications-service';
import { findNotificationBySource } from '@product/notifications-server/publish';
import type { Notification } from '@product/notifications-shared/notification';
import { ProfileReadRepository } from '@product/profile-shared/read-profile';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import {
  spaceInviteNoticeSource,
  spaceInviteSent,
} from '@product/spaces-shared/add-space-user-mutation';
import { visibleHostSql } from '@product/spaces-shared/host-block-sql';

const STILL_THE_SAME_INVITE_MS = 10 * 60_000;

async function inviteStands(
  tx: SqlTx,
  spaceId: string,
  userId: string
): Promise<boolean> {
  const rows = await tx.query(sql<{ id: string }>`
    SELECT s.id
      FROM spaces_users AS su
      INNER JOIN spaces AS s ON s.id = su.space_id
     WHERE su.id = ${spaceUserEntityId(spaceId, userId)}
       AND ${visibleHostSql(userId)} AND su.deleted_at IS NULL
       AND s.deleted_at IS NULL
       AND s.stopped_at IS NULL
       AND s.ended_at IS NULL`);
  return rows.length > 0;
}

function toldAlready(held: Notification | null, nowMs: number): boolean {
  const invitedAtMs = held?.payload['invitedAtMs'];
  return (
    typeof invitedAtMs === 'number' &&
    nowMs - invitedAtMs < STILL_THE_SAME_INVITE_MS
  );
}

export const spaceInviteNoticeConsumer = defineOutboxConsumer({
  id: 'spaces.notify.invite-sent',
  on: spaceInviteSent,
  async handler({ tx, clock, createId }, { spaceId, userId, invitedBy }) {
    const source = spaceInviteNoticeSource(spaceId);
    const [stands, held, host] = await Promise.all([
      inviteStands(tx, spaceId, userId),
      findNotificationBySource(tx, { userId, source }),
      new ProfileReadRepository(tx).readCardById(invitedBy),
    ]);
    const nowMs = clock.now();
    if (!stands || toldAlready(held, nowMs)) return;
    const username = host?.username ?? '';
    const label = username.length === 0 ? 'Someone' : `@${username}`;
    await new Notifications({ tx, clock, createId }).send({
      userId,
      source,
      category: 'informational',
      presentation: {
        title: `${label} invited you to play`,
        avatar: {
          fallbackLabel: label,
          avatarConfig: host?.avatarConfig ?? null,
        },
        deepLink: { path: '/space/[id]', params: { id: spaceId } },
      },
      actions: [],
      payload: {
        fromUserId: invitedBy,
        fromUsername: username,
        invitedAtMs: nowMs,
      },
      groupKey: 'spaces:invites',
      priority: 10,
      resurface: true,
      urgent: true,
    });
    return { notifyUserIds: [userId] };
  },
});
