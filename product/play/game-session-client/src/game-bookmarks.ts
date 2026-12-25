import { asKeyword } from '@platform/keyword-shared/keyword';
import { useDeviceBookmarks } from '@platform/kv-client/device-bookmarks';
import type { Accessor } from 'solid-js';

export function useGameBookmarks(owner: Accessor<string>) {
  return useDeviceBookmarks(
    owner,
    asKeyword('game.archive/bookmarks-v1'),
    asKeyword('game.archive/entries')
  );
}
