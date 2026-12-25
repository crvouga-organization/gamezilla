import { liveSession } from '@libs/observatory-shared-ts/live-session-query';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';
import { readLiveSession } from './live-session-reads';
import { onlineNowEntries } from './online-now-entries';
import { readerOf } from './query-reader';

export function liveSessionRunner() {
  return implementQuery(liveSession, {
    authorize: queryRequires(PERMISSION.observatoryWatch),
    async run(ctx, { sessionId }) {
      const reader = readerOf(ctx);
      const session = await readLiveSession(
        reader,
        sessionId,
        ctx.env.now().getTime()
      );
      if (session === null) return { online: false as const };
      const [entry] = await onlineNowEntries(reader, [session]);
      if (entry === undefined)
        throw new Error('A live session always has an online-now entry.');
      return {
        online: true as const,
        entry,
      };
    },
  });
}
