import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { multiplayerPeople } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { isErasedAccount } from '@libs/profile-shared-ts/deleted-account';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import type { Accessor } from 'solid-js';

const ACCOUNT_DELETION = 'account deletion';

export function useUnavailableOpponent(
  game: Accessor<MultiplayerGame | null>,
  myId: Accessor<string>
): Accessor<boolean> {
  const unavailable = createQuery(
    () => sql<{ person: string }>`
      SELECT blocked_id AS person FROM friends_blocks
      WHERE blocker_id = ${myId()} AND deleted_at IS NULL
      UNION
      SELECT id AS person FROM profile WHERE deleted_at IS NOT NULL`
  );
  return () => {
    const current = game();
    if (current === null) return false;
    const people = new Set(multiplayerPeople(current));
    if (
      current.reason === ACCOUNT_DELETION ||
      [...people].some(isErasedAccount)
    )
      return true;
    if (unavailable.isLoading()) return false;
    return unavailable.rows().some(({ person }) => people.has(person));
  };
}
