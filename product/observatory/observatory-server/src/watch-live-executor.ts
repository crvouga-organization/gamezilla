import { watchLiveSession } from '@product/observatory-shared/observatory-operations';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import { readLiveSession } from './live-session-reads';

export function watchLiveSessionExecutor() {
  return implementMutation(watchLiveSession, {
    async execute(ctx, { sessionId }) {
      const session = await readLiveSession(
        ctx.sql,
        sessionId,
        ctx.env.now().getTime()
      );
      return { online: session !== null };
    },
  });
}
