import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useGameBookmarks } from './game-bookmarks';
import { sameItems } from './history-identity';
import type { GameHistoryRecord } from './use-game-records';

function prefix(game: string, space: string | null) {
  return JSON.stringify([game, space]);
}

export function useArchiveBookmarks(
  owner: Accessor<string>,
  game: Accessor<string>
) {
  const store = useGameBookmarks(owner);
  const space = useSpaceRoomSessionId();
  const games = useTurnGames();
  const scope = createMemo(() => JSON.stringify([owner(), game(), space()]));
  const [selected, setSelected] = createSignal<string | null>(null);
  const active = () => selected() === scope();
  const remote = createMemo(() => prefix(game(), null));
  const matched = createMemo(
    () => {
      if (!active()) return null;
      const start = remote();
      return store
        .ids()
        .filter((id) => id.startsWith(start))
        .map((id) => id.slice(start.length));
    },
    {
      equals: (before, after) =>
        before === after ||
        (before !== null && after !== null && sameItems(before, after)),
    }
  );
  const ofThisGame = (id: string) =>
    id.startsWith(`[${JSON.stringify(game())},`);
  function savedAs(gameId: string, record: GameHistoryRecord) {
    const playedIn = record.matched ? null : (record.spaceId ?? space() ?? '');
    return prefix(gameId, playedIn) + record.id;
  }
  function replay(record: GameHistoryRecord) {
    const id = savedAs(games.forPosition(record.position).id, record);
    return {
      active: store.has(id),
      ready: store.ready(),
      loadFailed: store.loadFailed(),
      retry: store.retry,
      failed: store.failed((failedId) => failedId === id),
      toggle: () => store.toggle(id),
    };
  }
  return {
    active,
    matched,
    hasUnloadedSessions(saved: readonly GameHistoryRecord[]) {
      const local = (id: string) => ofThisGame(id) && !id.startsWith(remote());
      const total = store.ids().filter(local).length;
      return saved.filter((row) => !row.matched).length < total;
    },
    replay,
    ready: store.ready,
    loadFailed: store.loadFailed,
    retry: store.retry,
    failed: () => store.failed(ofThisGame),
    has: (record: GameHistoryRecord) => store.has(savedAs(game(), record)),
    toggle: () => setSelected(active() ? null : scope()),
  };
}
