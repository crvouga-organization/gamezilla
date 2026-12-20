import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useDeviceBookmarks } from '@pkgs/kv-root-client-ts/device-bookmarks';
import type { Accessor } from 'solid-js';

export function useGameBookmarks(owner: Accessor<string>) {
  return useDeviceBookmarks(
    owner,
    asKeyword('game.archive/bookmarks-v1'),
    asKeyword('game.archive/entries')
  );
}
