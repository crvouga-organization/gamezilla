import { notifyUserChannels } from '@libs/app-root-server-ts/notify-user-channels';
import type { Notification } from '@libs/notifications-shared-ts/notification';
import { NotificationsError } from '@libs/notifications-shared-ts/notifications-errors';
import { performNotificationAction } from '@libs/notifications-shared-ts/perform-notification-action';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { ExecuteCtx } from '@pkgs/sync-engine-results-shared-ts/mutation-executor';
import { implementMutation } from '@pkgs/sync-engine-server-ts/implement-mutation';
import {
  OperationFault,
  rejectOperation,
} from '@pkgs/sync-engine-server-ts/operation-errors';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { z } from 'zod';
import { dispatchNotificationAction } from './action-registry';
import { findNotificationById } from './publish';

const performedSchema = z.object({
  notifyUserIds: z.array(z.string()),
  tables: z.array(z.string()),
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
      `Unknown notification action: ${offered.actionId}`
    );
  return interaction;
}

function definitiveRefusal(error: unknown): unknown {
  if (error instanceof OperationFault) return error;
  if (error instanceof MutationError || error instanceof NotificationsError)
    return rejectOperation(error.code, error.message);
  return error;
}

function wrapInnerActionTx(
  tx: SqlClient,
  env: MutationEnv
): {
  readonly client: SqlClient;
  readonly capture: () => WriteCaptureSnapshot;
} {
  const wrapped = wrapMutationDb(tx, env);
  const client: SqlClient = propagateRequestMeta(tx, {
    connect: () => tx.connect(),
    disconnect: () => tx.disconnect(),
    prepare: (query) => tx.prepare(query),
    query: (query) => wrapped.tx.query(query),
    run: (query) => wrapped.tx.run(query),
    transaction: (run, mode) => tx.transaction(run, mode),
  });
  return { client, capture: wrapped.getCapture };
}

function wrapActionClient(
  db: SqlClient,
  env: MutationEnv,
  committed: WriteCaptureSnapshot[]
): {
  readonly client: SqlClient;
  readonly capture: () => WriteCaptureSnapshot;
} {
  const wrapped = wrapMutationDb(db, env);
  const client: SqlClient = propagateRequestMeta(db, {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => wrapped.tx.query(query),
    run: (query) => wrapped.tx.run(query),
    transaction: async (run, mode) => {
      let innerCapture: (() => WriteCaptureSnapshot) | undefined;
      const result = await db.transaction(async (inner) => {
        const sub = wrapInnerActionTx(inner, env);
        innerCapture = sub.capture;
        return run(sub.client);
      }, mode);
      const snapshot = innerCapture?.();
      if (snapshot !== undefined && snapshot.tables.length > 0) {
        committed.push(snapshot);
      }
      return result;
    },
  });
  return { client, capture: wrapped.getCapture };
}

async function performOffered(
  ctx: ExecuteCtx,
  offered: OfferedAction
): Promise<{
  readonly result: z.infer<typeof performedSchema>;
  readonly captures: readonly WriteCaptureSnapshot[];
}> {
  try {
    const interaction = await findOfferedAction(
      ctx.db,
      ctx.env.actorId,
      offered
    );
    const createId = sequentialIds(ctx.operation.id);
    const committed: WriteCaptureSnapshot[] = [];
    const wrapped = wrapActionClient(
      ctx.sql,
      { ...ctx.env, createId },
      committed
    );
    const effects = await dispatchNotificationAction({
      db: wrapped.client,
      actorId: ctx.env.actorId,
      deviceId: ctx.env.deviceId,
      interaction,
      actionId: offered.actionId,
      clock: { now: () => ctx.env.now().getTime() },
      createId,
    });
    const top = wrapped.capture();
    const captures = top.tables.length > 0 ? [top, ...committed] : committed;
    return {
      result: {
        notifyUserIds: [...effects.notifyUserIds],
        tables: [...(effects.tables ?? [])],
      },
      captures,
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
      let captures: readonly WriteCaptureSnapshot[] = [];
      const performed = await ctx.operation.step('perform', {
        run: async () => {
          const outcome = await performOffered(ctx, offered);
          captures = outcome.captures;
          return outcome.result;
        },
        result: performedSchema,
        reconcile: () => Promise.resolve({ found: false }),
      });
      await notifyUserChannels(
        performed.notifyUserIds,
        `notification-action:${offered.actionId}`,
        {
          sql: ctx.sql,
          now: () => ctx.env.now().getTime(),
          ...(performed.tables.length === 0
            ? {}
            : { tables: performed.tables }),
          ...(captures.length === 0 ? {} : { captures }),
        }
      );
      return { notificationId: offered.notificationId };
    },
  });
}
