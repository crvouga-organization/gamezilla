import type { SqlTx } from '@platform/sql-client-shared/interface';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { dismissOwnNotification } from '@product/notifications-shared/dismiss-notification';
import { buildNotificationId } from '@product/notifications-shared/notification-id';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import { multiplayerResultNoticeSource } from './multiplayer-notices';

export async function dismissMultiplayerResultNotice(
  tx: SqlTx,
  notice: { readonly gameId: string; readonly userId: string },
  nowMs: number
): Promise<readonly Record<string, unknown>[]> {
  await new MultiplayerGameRepository(tx).owned(notice.gameId, notice.userId);
  return dismissOwnNotification(
    tx,
    {
      id: buildNotificationId(
        multiplayerResultNoticeSource(notice.gameId),
        notice.userId
      ),
      userId: notice.userId,
    },
    new Date(nowMs).toISOString()
  );
}

export const dismissMultiplayerResultNoticeMutation = defineMutation({
  name: 'dismissMultiplayerResultNotice',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({ gameId: z.string().min(1) }),
  run: async (ctx, args) => {
    const serverNow = ctx.env.serverNow;
    if (serverNow === undefined) return;
    await dismissMultiplayerResultNotice(
      ctx.tx,
      { gameId: args.gameId, userId: ctx.env.actorId },
      serverNow().getTime()
    );
  },
});
