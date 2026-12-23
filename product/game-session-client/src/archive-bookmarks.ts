import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useTurnGames } from '@platform/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useGameBookmarks } from './game-bookmarks';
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
  const key = (record: GameHistoryRecord, gameId: string) =>
    prefix(gameId, record.matched ? null : (space() ?? '')) + record.id;
  const matched = createMemo(() => {
    if (!active()) return null;
    const start = prefix(game(), null);
    return store
      .ids()
      .filter((id) => id.startsWith(start))
      .map((id) => id.slice(start.length));
  });
  function replay(record: GameHistoryRecord) {
    const id = key(record, games.forPosition(record.position).id);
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
    replay,
    ready: store.ready,
    loadFailed: store.loadFailed,
    retry: store.retry,
    failed: () =>
      store.failed(
        (id) =>
          id.startsWith(prefix(game(), null)) ||
          id.startsWith(prefix(game(), space() ?? ''))
      ),
    has: (record: GameHistoryRecord) => store.has(key(record, game())),
    toggle: () => setSelected(active() ? null : scope()),
  };
}
