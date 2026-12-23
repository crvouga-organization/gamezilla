import { liveSession } from '@product/observatory-shared/live-session-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { type LiveSessionDetail, readLiveSession } from './live-session-reads';
import { onlineNowEntries } from './online-now-entries';
import type { SyntheticPopulationPortFactory } from './ports';
import { populationForRead, readerOf } from './query-reader';
import { fitsResult } from './result-bounds';

function shownFrame(session: LiveSessionDetail) {
  if (session.frame === null || session.frame_at === null) return null;
  if (!fitsResult(session.frame)) return null;
  return {
    html: session.frame,
    capturedAtMs: new Date(session.frame_at).getTime(),
  };
}

export function liveSessionRunner(population: SyntheticPopulationPortFactory) {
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
      const [entry] = await onlineNowEntries(
        reader,
        populationForRead(ctx, population),
        [session]
      );
      if (entry === undefined)
        throw new Error('A live session always has an online-now entry.');
      return {
        online: true as const,
        entry,
        frame: entry.kind === 'synthetic' ? shownFrame(session) : null,
      };
    },
  });
}
