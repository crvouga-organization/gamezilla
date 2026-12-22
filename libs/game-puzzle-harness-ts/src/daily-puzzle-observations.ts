import {
  type DailyResultRow,
  dailyScore,
  dailyStreak,
} from '@libs/game-puzzle-daily-shared-ts/daily-results';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { contentClient } from './content-actions';
import { contentActorId } from './content-identity';
import type { ContentHarness } from './content-system';
import { dailyRevisionOn, harnessDay } from './daily-puzzle-day';

function dailyResultRows(
  s: ContentHarness,
  clientId: string
): Promise<readonly DailyResultRow[]> {
  const owner = contentActorId(clientId.split(':')[0] ?? '');
  return contentClient(s, clientId).db.query(
    sql<DailyResultRow>`SELECT * FROM puzzle_content_daily_results WHERE owner_id = ${owner}`
  );
}

export async function dailyPuzzleSeen(
  s: ContentHarness,
  clientId: string,
  daysAgo = 0
): Promise<string> {
  return (await dailyRevisionOn(s, clientId, harnessDay(s) - daysAgo)).id;
}

export async function dailyScoreSeen(
  s: ContentHarness,
  clientId: string,
  daysAgo = 0
) {
  const day = harnessDay(s) - daysAgo;
  const row = (await dailyResultRows(s, clientId)).find(
    (entry) => entry.day === day
  );
  return row === undefined ? null : dailyScore(row);
}

export async function dailyStreakSeen(s: ContentHarness, clientId: string) {
  return dailyStreak(await dailyResultRows(s, clientId), harnessDay(s));
}
