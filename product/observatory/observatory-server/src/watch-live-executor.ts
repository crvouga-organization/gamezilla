import { notifyUserChannels } from '@product/app-root-server/notify-user-channels';
import { watchLiveSession } from '@product/observatory-shared/observatory-operations';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import { readLiveSession } from './live-session-reads';
import { LiveSessions } from './live-sessions';
import type { SyntheticPopulationPortFactory } from './ports';

function operationIds(operationId: string): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `${operationId}:${String(next)}`;
  };
}

export function watchLiveSessionExecutor(
  population: SyntheticPopulationPortFactory
) {
  return implementMutation(watchLiveSession, {
    async execute(ctx, { sessionId }) {
      const now = (): number => ctx.env.now().getTime();
      const ports = {
        clock: { now },
        createId: operationIds(ctx.operation.id),
      };
      const watched = await ctx.sql.transaction(async (tx) => {
        const session = await readLiveSession(tx, sessionId, now());
        if (session === null) return null;
        const users = await population(ports).syntheticUsersOf(tx, [
          session.account_id,
        ]);
        if (!users.has(session.account_id))
          return { accountId: session.account_id, started: false };
        const started = await new LiveSessions(tx, ports).watch({
          accountId: session.account_id,
          deviceId: session.device_id,
        });
        if (started)
          await population(ports).recordWatchStarted(tx, {
            actorId: ctx.env.accountId ?? ctx.env.actorId,
            sessionId,
            watchedAccountId: session.account_id,
          });
        return { accountId: session.account_id, started };
      });
      if (watched === null) return { online: false };
      if (watched.started)
        await notifyUserChannels(
          [watched.accountId],
          'observatory-live-watch',
          {
            tables: ['population_live_watches'],
            sql: ctx.sql,
            now,
          }
        );
      return { online: true };
    },
  });
}
