import { watchLiveSession } from '@libs/observatory-shared-ts/observatory-operations';
import { implementMutation } from '@pkgs/sync-engine-server-ts/implement-mutation';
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
