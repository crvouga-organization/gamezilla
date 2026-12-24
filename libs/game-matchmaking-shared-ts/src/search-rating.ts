import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { NEW_MULTIPLAYER_RATING } from './multiplayer-rating';
import type { MultiplayerRatingPool } from './time-control';

export async function searchRating(
  tx: SqlTx,
  args: {
    readonly ownerId: string;
    readonly ratingPool: MultiplayerRatingPool;
  }
): Promise<number> {
  const [player] = await tx.query(sql<{ rating: number }>`
    SELECT rating FROM chess_multiplayer_ratings
    WHERE owner_id = ${args.ownerId} AND speed = ${args.ratingPool}
      AND deleted_at IS NULL LIMIT 1
  `);
  return Number(player?.rating ?? NEW_MULTIPLAYER_RATING.rating);
}
