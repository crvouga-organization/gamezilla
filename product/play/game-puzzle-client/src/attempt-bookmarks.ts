import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useDeviceBookmarks } from '@pkgs/kv-root-client-ts/device-bookmarks';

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
