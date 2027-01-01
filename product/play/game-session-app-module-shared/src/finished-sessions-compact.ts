import sql, { bulk } from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { MatchHistoryOutcome } from '@product/match-history-shared/match-history-meta';
import type { MatchHistoryRowWrite } from '@product/match-history-shared/match-history-writer';

export function asHistoryOutcome(outcome: string): MatchHistoryOutcome {
  if (
    outcome === 'white' ||
    outcome === 'black' ||
    outcome === 'red' ||
    outcome === 'blue' ||
    outcome === 'draw' ||
    outcome === 'aborted'
  ) {
    return outcome;
  }
  return 'unscored';
}

export async function tryInsertSingleCompact(
  tx: MutationCtx['tx'],
  write: MatchHistoryRowWrite,
  iso: string
): Promise<boolean> {
  const inserted = await tx.run(sql`INSERT INTO match_history
    (id, white_id, black_id, rematch_of, meta, ratings, payload, created_at, updated_at, deleted_at)
    SELECT ${write.id}, ${write.whiteId}, ${write.blackId}, ${write.rematchOf},
      ${write.meta}, ${write.ratings}, ${write.payload}, ${write.endedAt}, ${iso}, NULL
    FROM (SELECT 1 AS anchor) AS _a
    WHERE NOT EXISTS (SELECT 1 FROM game_finished_sessions WHERE id = ${write.id})
    ON CONFLICT (id) DO NOTHING`);
  if (inserted.changes !== 1) return false;
  if (write.extraSeats.length > 0) {
    await tx.run(sql`INSERT INTO match_history_extra_seats
      (id, match_id, owner_id, seat, ended_at, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        write.extraSeats.map((seat) => [
          seat.id,
          seat.matchId,
          seat.ownerId,
          seat.seat,
          seat.endedAt,
          iso,
          iso,
          null,
        ])
      )} ON CONFLICT (match_id, seat) DO NOTHING`);
  }
  if (write.spaceId !== undefined) {
    await tx.run(sql`INSERT INTO match_history_spaces
      (id, match_id, space_id, ended_at, created_at, updated_at, deleted_at)
      VALUES (${write.id}, ${write.id}, ${write.spaceId}, ${write.endedAt}, ${iso}, ${iso}, NULL)
      ON CONFLICT (match_id) DO NOTHING`);
  }
  return true;
}
