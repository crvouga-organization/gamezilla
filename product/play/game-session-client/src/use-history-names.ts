import { useSpaceNames } from '@product/spaces-client/use-space-people';
import { createMemo } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
export function useHistoryNames(
  needed: () => boolean,
  rows: () => readonly GameHistoryRow[]
) {
  const enabled = createMemo(needed);
  return useSpaceNames(() => {
    if (!enabled()) return [];
    const ids: string[] = [];
    for (const row of rows()) {
      for (const player of row.players) {
        if (player.person) ids.push(player.person);
      }
    }
    return ids;
  }, 'together');
}
