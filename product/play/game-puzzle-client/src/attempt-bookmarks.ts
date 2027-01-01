import { asKeyword } from '@platform/keyword-shared/keyword';
import { useDeviceBookmarks } from '@platform/kv-client/device-bookmarks';
import { useMyId } from '@product/auth-client/use-current-user';
import { useContentGame } from '@product/puzzle-draft-client/game-context';

export function useAttemptBookmarks() {
  const game = useContentGame();
  const owner = useMyId();
  const marks = useDeviceBookmarks(
    owner,
    asKeyword('puzzle.archive/bookmarks-v1'),
    asKeyword('puzzle.archive/entries')
  );
  const key = (id: string) => JSON.stringify([game.id, id]);
  return {
    available: marks.available,
    has: (id: string) => marks.has(key(id)),
    ready: marks.ready,
    loadFailed: marks.loadFailed,
    retry: marks.retry,
    failed: (id: string) => marks.failed((entry) => entry === key(id)),
    toggle: (id: string) => marks.toggle(key(id)),
  };
}

export function useOwnedAttemptBookmarks(ownerId: () => string) {
  const owner = useMyId();
  const bookmarks = useAttemptBookmarks();
  return () => (ownerId() === owner() ? bookmarks : undefined);
}
