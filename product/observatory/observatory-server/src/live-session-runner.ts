import { liveSession } from '@product/observatory-shared/live-session-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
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
