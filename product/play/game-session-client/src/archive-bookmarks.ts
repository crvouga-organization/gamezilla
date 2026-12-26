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
  const local = createMemo(() => prefix(game(), space() ?? ''));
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
  function replay(record: GameHistoryRecord) {
    const gameId = games.forPosition(record.position).id;
    const id =
      prefix(gameId, record.matched ? null : (space() ?? '')) + record.id;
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
      store.failed((id) => id.startsWith(remote()) || id.startsWith(local())),
    has: (record: GameHistoryRecord) =>
      store.has((record.matched ? remote() : local()) + record.id),
    toggle: () => setSelected(active() ? null : scope()),
  };
}
