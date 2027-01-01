import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { ExecuteCtx } from '@platform/sync-engine-results-shared/mutation-executor';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import {
  OperationFault,
  rejectOperation,
} from '@platform/sync-engine-server/operation-errors';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { notifyUserChannels } from '@product/app-root-server/notify-user-channels';
import type { Notification } from '@product/notifications-shared/notification';
import { NotificationsError } from '@product/notifications-shared/notifications-errors';
import { performNotificationAction } from '@product/notifications-shared/perform-notification-action';
import * as z from 'zod';
import { dispatchNotificationAction } from './action-registry';
import { findNotificationById } from './publish';

const performedSchema = z.object({
  notifyUserIds: z.array(z.string()),
  numbers: z.record(z.string(), z.string()),
  tables: z.array(z.string()),
  rows: z
    .record(z.string(), z.array(z.record(z.string(), z.unknown())))
    .optional(),
});

type OfferedAction = {
  readonly notificationId: string;
  readonly actionId: string;
};

function sequentialIds(operationId: string): CreateId {
  let next = 0;
  return () => {
    next += 1;
    return `${operationId}:${String(next)}`;
  };
}

async function findOfferedAction(
  db: Pick<SqlTx, 'query'>,
  actorId: string,
  offered: OfferedAction
): Promise<Notification> {
  const interaction = await findNotificationById(
    db,
    actorId,
    offered.notificationId
  );
  if (interaction === null)
    throw new NotificationsError(
      'NOTIFICATIONS_NOT_FOUND',
      'Notification not found'
    );
  if (!interaction.actions.some((action) => action.id === offered.actionId))
    throw new NotificationsError(
      'NOTIFICATIONS_UNKNOWN_ACTION',
      'Unknown notification action'
    );
  return interaction;
}

function definitiveRefusal(error: unknown): unknown {
  if (error instanceof OperationFault) return error;
  if (error instanceof MutationError || error instanceof NotificationsError)
    return rejectOperation(error.code, error.message);
  return error;
}

async function performOffered(
  ctx: ExecuteCtx,
  offered: OfferedAction
): Promise<z.infer<typeof performedSchema>> {
  try {
    const interaction = await findOfferedAction(
      ctx.db,
      ctx.env.actorId,
      offered
    );
    const effects = await dispatchNotificationAction({
      db: ctx.sql,
      actorId: ctx.env.actorId,
      deviceId: ctx.env.deviceId,
      interaction,
      actionId: offered.actionId,
      clock: { now: () => ctx.env.now().getTime() },
      createId: sequentialIds(ctx.operation.id),
    });
    return {
      notifyUserIds: [...effects.notifyUserIds],
      numbers: Object.fromEntries(effects.numbers),
      tables: [...(effects.tables ?? [])],
      ...(effects.rows === undefined
        ? {}
        : {
            rows: Object.fromEntries(
              Object.entries(effects.rows).map(([table, list]) => [
                table,
                list.map((row) => ({ ...row })),
              ])
            ),
          }),
    };
  } catch (error) {
    throw definitiveRefusal(error);
  }
}

export function performActionExecutor() {
  return implementMutation(performNotificationAction, {
    authorize: async ({ db, env }, offered) => {
      try {
        await findOfferedAction(db, env.actorId, offered);
      } catch (error) {
        throw error instanceof NotificationsError
          ? new MutationError(error.code, error.message)
          : error;
      }
    },
    execute: async (ctx, offered) => {
      const performed = await ctx.operation.step('perform', {
        run: () => performOffered(ctx, offered),
        result: performedSchema,
        reconcile: () => Promise.resolve({ found: false }),
      });
      const numbers = new Map(Object.entries(performed.numbers));
      const hasChanges =
        numbers.size > 0 ||
        performed.tables.length > 0 ||
        performed.rows !== undefined;
      if (performed.notifyUserIds.length > 0 && hasChanges) {
        await notifyUserChannels(
          performed.notifyUserIds,
          `notification-action:${offered.actionId}`,
          {
            sql: ctx.sql,
            now: () => ctx.env.now().getTime(),
            numbers,
            ...(performed.tables.length === 0
              ? {}
              : { tables: performed.tables }),
            ...(performed.rows === undefined ? {} : { rows: performed.rows }),
          }
        );
      }
      return { notificationId: offered.notificationId };
    },
  });
}
