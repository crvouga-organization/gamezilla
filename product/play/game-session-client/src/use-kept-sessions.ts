import { createMappedQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { keptSessionOf } from '@product/game-session-app-module-shared/finished-sessions';
import {
  FINISHED_SESSIONS_PAGE,
  FINISHED_SESSIONS_START,
  type FinishedSessionsCursor,
  finishedSessionsQuery,
  heldFinishedSessions,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import { retain } from './history-pagination';

export function useKeptSessions(
  person: Accessor<string>,
  gameId: Accessor<string>,
  deviceOnly = false
) {
  const sync = useSyncEngine();
  const [pages, setPages] = createSignal<readonly FinishedSessionsCursor[]>(
    () => {
      gameId();
      return [FINISHED_SESSIONS_START];
    }
  );
  const asked = createMemo(() =>
    pages().map((page) => ({
      name: finishedSessionsQuery.name,
      params: { gameId: gameId(), ...page },
    }))
  );
  const [answered, setAnswered] = createSignal(() => asked().length === 0);
  createEffect(asked, (queries) => {
    if (deviceOnly) return;
    const held = sync.subscribeQueries(queries);
    let live = true;
    void held.ready.then((ready) => {
      if (live && ready) setAnswered(true);
    });
    return () => {
      live = false;
      held.unsubscribe();
    };
  });
  const kept = createMappedQuery(
    () =>
      heldFinishedSessions(
        person(),
        gameId(),
        pages().length * FINISHED_SESSIONS_PAGE
      ),
    (row) => ({
      next: { beforeAt: row.ended_at, beforeId: row.id },
      spaceId: row.space_id,
      game: keptSessionOf(row),
    })
  );
  const saved = retain(kept, () => JSON.stringify([person(), gameId()]));
  const fetching = () => !deviceOnly && sync.status().online && !answered();
  const shownPages = () =>
    fetching() && pages().length > 1 ? pages().length - 1 : pages().length;
  return {
    rows: saved.rows,
    isLoading: () => saved.isLoading() || fetching(),
    hasMore: () => saved.rows().length >= shownPages() * FINISHED_SESSIONS_PAGE,
    loadMore: () => {
      const last = saved.rows().at(-1);
      if (last !== undefined && !fetching())
        setPages((loaded) => [...loaded, last.next]);
    },
  };
}
