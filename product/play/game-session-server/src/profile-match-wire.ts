import { wireCount } from '@platform/sync-engine-results-shared/result-values';
import { PROFILE_ACTIVITY_LIMIT } from '@product/game-matchmaking-shared/profile-match-queries';
import {
  compareRecentItems,
  countsFromRawRows,
  type FinishedSummary,
  type GamesOf,
  type KeptSummary,
  recentFromRaw,
} from './finished-game-summary';

export function wireCounts(
  summary: FinishedSummary | KeptSummary,
  userId: string
) {
  const counts =
    summary.kind === 'sql'
      ? summary.counts
      : countsFromRawRows(summary.rows, userId);
  return {
    finished: wireCount(counts.finished),
    won: wireCount(counts.won),
    drawn: wireCount(counts.drawn),
  };
}

export async function wireRecent(
  summary: FinishedSummary | KeptSummary,
  userId: string,
  gamesOf: GamesOf
) {
  const items = (
    summary.kind === 'sql'
      ? [...summary.recent]
      : recentFromRaw(summary.rows, userId)
  )
    .sort(compareRecentItems)
    .slice(0, PROFILE_ACTIVITY_LIMIT);
  const gameOf = await gamesOf(
    items
      .filter((item) => item.gameId === null)
      .map((item) => ({
        white_id: '',
        black_id: '',
        outcome: '',
        time_control: item.timeControl,
        fen: item.fen,
      }))
  );
  return {
    recent: items.map((item) => ({
      id: item.id,
      gameId:
        item.gameId ??
        gameOf({ time_control: item.timeControl, fen: item.fen }),
      result: item.result,
      startedAt: item.startedAt,
    })),
  };
}
