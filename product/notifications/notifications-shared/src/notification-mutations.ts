import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import { dismissOwnNotification } from './dismiss-notification';
import { TURN_NOTICE } from './notification';
import type { NotificationsErrorCode } from './notifications-errors';

const NOTIFICATION_NOT_FOUND: NotificationsErrorCode =
  'NOTIFICATIONS_NOT_FOUND';

export const notificationRef = z.object({
  notificationId: z.string().min(1).max(512),
});

async function requireOwnNotification(
  tx: MutationDb,
  env: MutationEnv,
  notificationId: string
): Promise<void> {
  const rows = await tx.query(sql<{ id: string }>`
    SELECT id FROM notifications
     WHERE id = ${notificationId} AND user_id = ${env.actorId}`);
  if (rows.length === 0)
    throw new MutationError(NOTIFICATION_NOT_FOUND, 'Notification not found');
}

export const setTurnMuted = defineMutation({
  name: 'setTurnMuted',
  args: notificationRef.extend({ muted: z.boolean() }),
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }, { notificationId, muted }) {
    await requireOwnNotification(tx, env, notificationId);
    await tx.run(sql`
      UPDATE notifications
         SET push_muted = ${muted}, updated_at = ${env.now().toISOString()}
       WHERE id = ${notificationId} AND user_id = ${env.actorId}
         AND source_type = ${TURN_NOTICE}`);
  },
});

export const markNotificationRead = defineMutation({
  name: 'markNotificationRead',
  args: notificationRef.extend({ raisedAt: z.iso.datetime().optional() }),
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }, { notificationId, raisedAt }) {
    await requireOwnNotification(tx, env, notificationId);
    const nowIso = env.now().toISOString();
    if (raisedAt !== undefined) {
      await tx.run(sql`
        UPDATE notifications SET read_at = ${nowIso}, updated_at = ${nowIso}
         WHERE id = ${notificationId} AND user_id = ${env.actorId}
           AND created_at = ${raisedAt} AND read_at IS NULL AND active IS TRUE`);
      return;
    }
    await tx.run(sql`
      UPDATE notifications
         SET read_at = ${nowIso}, updated_at = ${nowIso}
       WHERE id = ${notificationId} AND user_id = ${env.actorId}`);
  },
});

export const markAllNotificationsRead = defineMutation({
  name: 'markAllNotificationsRead',
  args: z.object({}),
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }) {
    const nowIso = env.now().toISOString();
    if (env.serverNow === undefined && env.coalescedLocalWrite === true) {
      const rows = await tx.query<{ readonly id: string }>(sql`
        SELECT id FROM notifications
         WHERE user_id = ${env.actorId}
           AND read_at IS NULL
           AND active IS TRUE
           AND archived_at IS NULL
           AND dismissed_at IS NULL`);
      if (rows.length === 0) return;
      await Promise.all(
        rows.map((row) =>
          tx.run(sql`
            UPDATE notifications
               SET read_at = ${nowIso}, updated_at = ${nowIso}
             WHERE id = ${row.id}
               AND user_id = ${env.actorId}
               AND read_at IS NULL`)
        )
      );
      return;
    }
    await tx.run(sql`
      UPDATE notifications
         SET read_at = ${nowIso}, updated_at = ${nowIso}
       WHERE user_id = ${env.actorId}
         AND read_at IS NULL
         AND active IS TRUE
         AND archived_at IS NULL
         AND dismissed_at IS NULL`);
  },
});

export const archiveNotification = defineMutation({
  name: 'archiveNotification',
  args: notificationRef,
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }, { notificationId }) {
    await requireOwnNotification(tx, env, notificationId);
    const nowIso = env.now().toISOString();
    await tx.run(sql`
      UPDATE notifications
         SET archived_at = ${nowIso},
             read_at = COALESCE(read_at, ${nowIso}),
             updated_at = ${nowIso}
       WHERE id = ${notificationId} AND user_id = ${env.actorId}`);
  },
});

export const dismissNotification = defineMutation({
  name: 'dismissNotification',
  args: notificationRef,
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }, { notificationId }) {
    await requireOwnNotification(tx, env, notificationId);
    await dismissOwnNotification(
      tx,
      { id: notificationId, userId: env.actorId },
      env.now().toISOString()
    );
  },
});

export const INBOX_CHOICE_MUTATIONS = [
  markNotificationRead,
  markAllNotificationsRead,
  archiveNotification,
  dismissNotification,
  setTurnMuted,
] as const;
