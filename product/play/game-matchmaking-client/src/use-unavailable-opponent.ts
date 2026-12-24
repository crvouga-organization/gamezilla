import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import { isErasedAccount } from '@product/profile-shared/deleted-account';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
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
