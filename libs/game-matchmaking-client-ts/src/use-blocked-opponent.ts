import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { multiplayerPeople } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import type { Accessor } from 'solid-js';

export function useBlockedOpponent(
  game: Accessor<MultiplayerGame | null>,
  myId: Accessor<string>
): Accessor<boolean> {
  const blocks = createQuery(
    () => sql<{ blocked_id: string }>`
      SELECT blocked_id FROM friends_blocks
      WHERE blocker_id = ${myId()} AND deleted_at IS NULL`
  );
  return () => {
    const current = game();
    if (current === null || blocks.isLoading()) return false;
    const people = new Set(multiplayerPeople(current));
    return blocks.rows().some((block) => people.has(block.blocked_id));
  };
}
