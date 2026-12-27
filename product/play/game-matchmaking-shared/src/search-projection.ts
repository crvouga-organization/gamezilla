import { asKeyword } from '@platform/keyword-shared/keyword';
import { readCurrent } from '@platform/matchmaking-sql-shared/search-read';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { OPPONENT_TIME_CONTROL_KEY } from '@product/game-matchmaking-search-shared/search-config';
import { OPPONENT_STAKES_KEY, type PlayStakes, stakesOf } from './match-choice';
import { SEARCH_LEASE_MS } from './search-lease';

export async function projectFormedOpponentSearches(
  tx: SqlTx,
  args: {
    readonly participantIds: readonly string[];
    readonly matchId: string;
    readonly timeControl: string;
    readonly nowMs: number;
  }
): Promise<void> {
  const iso = new Date(args.nowMs).toISOString();
  const participantIds: readonly string[] = args.participantIds;
  await tx.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, created_at, updated_at, deleted_at)
    SELECT w.owner_id, w.owner_id, w.id, ${'matched'}, ${args.matchId}, w.joined_at,
      w.ended_at, w.formulas, ${args.timeControl}, ${iso}, ${iso}, ${null}
    FROM matchmaking_waiting w JOIN matchmaking_owners o ON o.id = w.owner_id AND o.current_id = w.id
    WHERE w.id IN (${join(participantIds)})
    ON CONFLICT (id) DO UPDATE SET search_id = excluded.search_id, standing = excluded.standing,
      match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
      observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
      time_control = excluded.time_control, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
}

export async function writeStartedOpponentSearchProjection(
  tx: SqlTx,
  args: {
    readonly ownerId: string;
    readonly participantId: string;
    readonly spaceId: string;
    readonly joinedAtMs: number;
    readonly observedAtMs: number;
    readonly formulas: unknown;
    readonly timeControl: string;
    readonly stakes: PlayStakes;
  }
): Promise<void> {
  const iso = new Date(args.observedAtMs).toISOString();
  await tx.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, space_id, lease_until_ms, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, stakes, created_at, updated_at, deleted_at)
    VALUES (${args.ownerId}, ${args.ownerId}, ${args.participantId}, ${args.spaceId}, ${args.joinedAtMs + SEARCH_LEASE_MS}, ${'waiting'}, ${null},
      ${args.joinedAtMs}, ${args.observedAtMs}, ${JSON.stringify(args.formulas)}, ${args.timeControl}, ${args.stakes}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE SET space_id = excluded.space_id, lease_until_ms = excluded.lease_until_ms, search_id = excluded.search_id, standing = excluded.standing,
      match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
      observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
      time_control = COALESCE(excluded.time_control, chess_opponent_searches.time_control),
      stakes = COALESCE(excluded.stakes, chess_opponent_searches.stakes),
      updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
}

export async function projectOpponentSearch(
  tx: SqlTx,
  ownerId: string,
  nowMs: number
): Promise<void> {
  const search = await readCurrent(tx, ownerId, nowMs);
  if (search === null) return;
  const standing = search.result?.status ?? 'ended';
  const matchId =
    search.result?.status === 'matched' ? search.result.matchId : null;
  const control = search.result?.data[asKeyword(OPPONENT_TIME_CONTROL_KEY)];
  const timeControl = typeof control === 'string' ? control : null;
  const asked = search.result?.data[asKeyword(OPPONENT_STAKES_KEY)];
  const stakes =
    search.result === null || search.result === undefined
      ? null
      : stakesOf({ stakes: typeof asked === 'string' ? asked : null });
  const iso = new Date(nowMs).toISOString();
  await tx.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, stakes, created_at, updated_at, deleted_at)
    VALUES (${ownerId}, ${ownerId}, ${search.participantId}, ${standing}, ${matchId},
      ${search.joinedAtMs}, ${search.observedAtMs}, ${JSON.stringify(search.formulas)}, ${timeControl}, ${stakes}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE SET search_id = excluded.search_id, standing = excluded.standing,
      match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
      observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
      time_control = COALESCE(excluded.time_control, chess_opponent_searches.time_control),
      stakes = COALESCE(excluded.stakes, chess_opponent_searches.stakes),
      updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
}
