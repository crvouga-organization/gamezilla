import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { Accessor } from 'solid-js';

export function useMultiplayerHand(
  game: Accessor<MultiplayerGame | null>,
  myId: Accessor<string>
): {
  readonly hand: Accessor<string | null>;
  readonly isLoading: Accessor<boolean>;
} {
  const own = createQuery(
    () => sql<{ hand: string }>`SELECT hand FROM chess_multiplayer_hands
    WHERE game_id = ${game()?.id ?? ''} AND owner_id = ${myId()} AND deleted_at IS NULL`
  );
  return {
    hand: () => (own.isLoading() ? null : (own.rows()[0]?.hand ?? null)),
    isLoading: own.isLoading,
  };
}
