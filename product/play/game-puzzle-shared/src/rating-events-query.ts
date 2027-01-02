import sql, { empty } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

export const PUZZLE_FEED_RATING_EVENT_LIMIT = 5000;

export const PUZZLE_RATING_BOOKMARK_OVERLAP_MS = 10 * 60_000;
const PUZZLE_RATING_MARK_MARGIN_MS = PUZZLE_RATING_BOOKMARK_OVERLAP_MS + 60_000;

function nextRatingBookmark(
  rows: readonly QueryRow[],
  isWhole: boolean,
  nowMs?: number
): string | null {
  if (!isWhole || rows.length === 0) return null;
  let latest = -Infinity;
  for (const row of rows) {
    const raw = row['at'];
    if (raw === null || raw === undefined) return null;
    const ms = raw instanceof Date ? raw.getTime() : Date.parse(String(raw));
    if (Number.isNaN(ms)) return null;
    if (ms > latest) latest = ms;
  }
  const ceiling = nowMs === undefined ? latest : Math.min(latest, nowMs);
  return new Date(
    Math.max(0, ceiling - PUZZLE_RATING_MARK_MARGIN_MS)
  ).toISOString();
}

function sinceRatingAtOf(bookmark: Bookmark | undefined): string | null {
  return bookmark === undefined || bookmark.changedBehind
    ? null
    : bookmark.mark;
}

export const puzzleFeedRatingEventsQuery = defineQuery({
  hydrates: ['chess_puzzle_rating_events'],
  name: 'chessPuzzleRatingEvents',
  changesWith: 'owner',
  limit: PUZZLE_FEED_RATING_EVENT_LIMIT,
  bookmark: {
    next: ({ chess_puzzle_rating_events: rows = [] }, isWhole, nowMs) =>
      nextRatingBookmark(rows, isWhole, nowMs),
    open: async () => [],
  },
  async run({ db, env, bookmark }) {
    const since = sinceRatingAtOf(bookmark);
    const rows = await db.query(sql`
      SELECT
        id,
        owner_id,
        puzzle_id,
        puzzle_rating,
        outcome,
        score_permille,
        rating_before,
        rating_after,
        rating_deviation_before,
        rating_deviation_after,
        volatility_micros_after,
        "at",
        deleted_at
      FROM chess_puzzle_rating_events
      WHERE owner_id = ${env.actorId}
        ${since === null ? empty : sql`AND "at" >= ${since}`}
      ORDER BY "at" DESC NULLS LAST, id ASC
`);
    return { chess_puzzle_rating_events: rows };
  },
});
