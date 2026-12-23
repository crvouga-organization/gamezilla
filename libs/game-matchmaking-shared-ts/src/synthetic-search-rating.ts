import { OPPONENT_RATING_KEY } from '@libs/game-matchmaking-search-shared-ts/search-config';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

import { NEW_MULTIPLAYER_RATING } from './multiplayer-rating';
import type { MultiplayerRatingPool } from './time-control';

export async function searchRating(
  tx: SqlTx,
  args: {
    readonly ownerId: string;
    readonly ratingPool: MultiplayerRatingPool;
    readonly poolSignature: string;
  }
): Promise<number> {
  const [player] = await tx.query(sql<{
    account_kind: string | null;
    rating: number | string | null;
  }>`SELECT
    (SELECT account_kind FROM profile
      WHERE id = ${args.ownerId} AND deleted_at IS NULL) AS account_kind,
    (SELECT rating FROM chess_multiplayer_ratings
      WHERE owner_id = ${args.ownerId} AND speed = ${args.ratingPool}
        AND deleted_at IS NULL LIMIT 1) AS rating`);
  const ownRating = Number(player?.rating ?? NEW_MULTIPLAYER_RATING.rating);
  if (player?.account_kind !== 'synthetic') return ownRating;
  const waiting = await tx.query(
    sql<{ data: unknown }>`SELECT w.data FROM matchmaking_waiting AS w
      JOIN matchmaking_owners AS o ON o.id = w.owner_id AND o.current_id = w.id
      LEFT JOIN profile AS p ON p.id = w.owner_id
      WHERE w.partition_signature = ${args.poolSignature} AND w.deleted_at IS NULL
        AND o.deleted_at IS NULL AND o.available = ${true} AND w.owner_id <> ${args.ownerId}
        AND (p.account_kind IS NULL OR p.account_kind <> ${'synthetic'})
      ORDER BY w.joined_at ASC NULLS LAST, w.id ASC LIMIT 1`
  );
  const raw = waiting[0]?.data;
  const data: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const rating: unknown =
    typeof data === 'object' && data !== null && OPPONENT_RATING_KEY in data
      ? data[OPPONENT_RATING_KEY]
      : undefined;
  return typeof rating === 'number' ? rating : ownRating;
}
