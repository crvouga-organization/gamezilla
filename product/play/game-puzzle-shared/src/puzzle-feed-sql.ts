import type { Sql, SqlFragment } from '@platform/sql-shared/sql';
import sql, { empty, join } from '@platform/sql-shared/sql';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { PUZZLE_MIN_PLAYS, PUZZLE_MIN_POPULARITY } from './pool-ratings';
import type { PuzzleFeedHistoryFilter } from './puzzle-feed-config';
import {
  capPuzzleCandidateOffset,
  PUZZLE_CANDIDATE_LIMIT,
  type PuzzleCandidateRow,
  type PuzzleExhaustedCandidateRow,
} from './puzzle-feed-selection';
import { puzzleNamespaceCondition } from './puzzle-namespace';

export type BuildPuzzleFilterArgs = {
  readonly namespace: string;
  readonly rating: number;
  readonly halfWindow: number | null;
  readonly ownerId: string;
  readonly historyFilter: PuzzleFeedHistoryFilter;
  readonly themes: readonly string[];
  readonly currentPuzzleId: string | null;
};

function buildThemeCondition(themes: readonly string[]): SqlFragment | null {
  if (themes.length === 0) return null;
  const motifs = themes
    .filter((theme) => !theme.startsWith('tag:'))
    .map((theme) => sql<void>`instr(themes, ${JSON.stringify(theme)}) > 0`);
  const tags = themes
    .filter((theme) => theme.startsWith('tag:'))
    .map(
      (theme) =>
        sql<void>`instr(opening_tags, ${JSON.stringify(theme.slice(4))}) > 0`
    );
  if (!tags.length) return sql<void>`(${join(motifs, ' OR ')})`;
  if (!motifs.length) return sql<void>`(${join(tags, ' OR ')})`;
  return sql<void>`((${join(motifs, ' OR ')}) AND (${join(tags, ' OR ')}))`;
}

function themeAnd(themes: readonly string[]) {
  const condition = buildThemeCondition(themes);
  return condition ? sql`AND ${condition}` : empty;
}

function historyAnd(ownerId: string, historyFilter: PuzzleFeedHistoryFilter) {
  if (ownerId.length === 0 || historyFilter === 'any') return empty;
  if (historyFilter === 'neverSeen') {
    return sql`AND id NOT IN (
      SELECT puzzle_id FROM chess_puzzle_interactions WHERE owner_id = ${ownerId}
    )`;
  }
  if (historyFilter === 'seen') {
    return sql`AND id IN (
      SELECT puzzle_id FROM chess_puzzle_interactions WHERE owner_id = ${ownerId}
    )`;
  }
  return sql`AND id IN (
    SELECT failed_try.puzzle_id
    FROM chess_puzzle_interactions AS failed_try
    WHERE failed_try.owner_id = ${ownerId}
      AND failed_try.kind = ${PUZZLE_INTERACTION_KIND.failed}
      AND NOT EXISTS (
        SELECT 1
        FROM chess_puzzle_interactions AS earlier
        WHERE earlier.owner_id = failed_try.owner_id
          AND earlier.puzzle_id = failed_try.puzzle_id
          AND earlier.kind IN (
            ${PUZZLE_INTERACTION_KIND.solved},
            ${PUZZLE_INTERACTION_KIND.failed},
            ${PUZZLE_INTERACTION_KIND.abandoned}
          )
          AND (
            earlier.activity_order < failed_try.activity_order
            OR (
              earlier.activity_order = failed_try.activity_order
              AND earlier."at" < failed_try."at"
            )
            OR (
              earlier.activity_order = failed_try.activity_order
              AND earlier."at" = failed_try."at"
              AND earlier.id < failed_try.id
            )
          )
      )
  )`;
}

function currentPuzzleAnd(currentPuzzleId: string | null) {
  if (currentPuzzleId === null || currentPuzzleId.length === 0) return empty;
  return sql`AND id != ${currentPuzzleId}`;
}

function qualityAnd() {
  return sql`AND popularity >= ${PUZZLE_MIN_POPULARITY} AND nb_plays >= ${PUZZLE_MIN_PLAYS}`;
}

const CANDIDATE_ORDER = sql<void>`ORDER BY popularity DESC, nb_plays DESC, id ASC`;

export type BuildPuzzleCandidatesSqlArgs = BuildPuzzleFilterArgs & {
  readonly pickOffset?: number;
};

export function buildPuzzleCandidatesSql(
  args: BuildPuzzleCandidatesSqlArgs
): Sql<PuzzleCandidateRow> {
  const themes: readonly string[] = args.themes;
  const pickOffset = capPuzzleCandidateOffset(args.pickOffset ?? 0);
  if (args.halfWindow === null) {
    return sql<PuzzleCandidateRow>`
      SELECT id, rating
      FROM chess_puzzles
      WHERE deleted_at IS NULL
        AND ${puzzleNamespaceCondition(args.namespace)}
        ${qualityAnd()}
        ${historyAnd(args.ownerId, args.historyFilter)}
        ${themeAnd(themes)}
        ${currentPuzzleAnd(args.currentPuzzleId)}
      ORDER BY ABS(rating - ${args.rating}) ASC, popularity DESC,
        nb_plays DESC, id ASC
      LIMIT ${PUZZLE_CANDIDATE_LIMIT}
    `;
  }
  return sql<PuzzleCandidateRow>`
    SELECT id, rating
    FROM chess_puzzles
    WHERE deleted_at IS NULL
      AND ${puzzleNamespaceCondition(args.namespace)}
      ${qualityAnd()}
      AND rating >= ${Math.max(0, args.rating - args.halfWindow)}
      AND rating <= ${args.rating + args.halfWindow}
      ${historyAnd(args.ownerId, args.historyFilter)}
      ${themeAnd(themes)}
      ${currentPuzzleAnd(args.currentPuzzleId)}
    ${CANDIDATE_ORDER}
    LIMIT ${PUZZLE_CANDIDATE_LIMIT}
    OFFSET ${pickOffset}
  `;
}

export type BuildExhaustedPuzzleCandidatesArgs = {
  readonly namespace: string;
  readonly ownerId: string;
  readonly themes: readonly string[];
  readonly currentPuzzleId: string | null;
};

export function buildExhaustedPuzzleCandidatesSql(
  args: BuildExhaustedPuzzleCandidatesArgs
): Sql<PuzzleExhaustedCandidateRow> {
  const themes: readonly string[] = args.themes;
  return sql<PuzzleExhaustedCandidateRow>`
    WITH played AS (
      SELECT
        puzzle_id,
        MAX("at") AS last_at,
        MAX(activity_order) AS last_order
      FROM chess_puzzle_interactions
      WHERE owner_id = ${args.ownerId}
      GROUP BY puzzle_id
    )
    SELECT
      e.id,
      e.rating,
      p.last_at,
      p.last_order
    FROM chess_puzzles e
    INNER JOIN played p ON p.puzzle_id = e.id
    WHERE e.deleted_at IS NULL
      AND ${puzzleNamespaceCondition(args.namespace)}
      ${qualityAnd()}
      ${themeAnd(themes)}
      ${currentPuzzleAnd(args.currentPuzzleId)}
    ORDER BY p.last_order ASC, p.last_at ASC, e.id ASC, p.puzzle_id ASC
    LIMIT ${PUZZLE_CANDIDATE_LIMIT}
  `;
}

export type PuzzleCountRow = { readonly value: number };

export function buildPuzzleMatchedCountSql(
  args: BuildPuzzleFilterArgs
): Sql<PuzzleCountRow> {
  const themes: readonly string[] = args.themes;
  if (args.halfWindow === null) {
    return sql<PuzzleCountRow>`
      SELECT COUNT(*) AS value
      FROM chess_puzzles
      WHERE deleted_at IS NULL
        AND ${puzzleNamespaceCondition(args.namespace)}
        ${qualityAnd()}
        ${historyAnd(args.ownerId, args.historyFilter)}
        ${themeAnd(themes)}
        ${currentPuzzleAnd(args.currentPuzzleId)}
    `;
  }
  return sql<PuzzleCountRow>`
    SELECT COUNT(*) AS value
    FROM chess_puzzles
    WHERE deleted_at IS NULL
      AND ${puzzleNamespaceCondition(args.namespace)}
      ${qualityAnd()}
      AND rating >= ${Math.max(0, args.rating - args.halfWindow)}
      AND rating <= ${args.rating + args.halfWindow}
      ${historyAnd(args.ownerId, args.historyFilter)}
      ${themeAnd(themes)}
      ${currentPuzzleAnd(args.currentPuzzleId)}
  `;
}

export function buildPuzzleTotalCountSql(
  namespace: string
): Sql<PuzzleCountRow> {
  return sql<PuzzleCountRow>`
    SELECT COUNT(*) AS value
    FROM chess_puzzles
    WHERE deleted_at IS NULL
      AND ${puzzleNamespaceCondition(namespace)}
  `;
}

export function buildPuzzleBandCountSql(args: {
  readonly namespace: string;
  readonly rating: number;
  readonly halfWindow: number | null;
}): Sql<PuzzleCountRow> {
  if (args.halfWindow === null) {
    return sql<PuzzleCountRow>`
      SELECT COUNT(*) AS value
      FROM chess_puzzles
      WHERE deleted_at IS NULL
        AND ${puzzleNamespaceCondition(args.namespace)}
    `;
  }
  return sql<PuzzleCountRow>`
    SELECT COUNT(*) AS value
    FROM chess_puzzles
    WHERE deleted_at IS NULL
      AND ${puzzleNamespaceCondition(args.namespace)}
      AND rating >= ${Math.max(0, args.rating - args.halfWindow)}
      AND rating <= ${args.rating + args.halfWindow}
  `;
}

export function buildPuzzlePoolArrivalReadSql(args: {
  readonly namespace: string;
  readonly poolArrived: boolean;
}): Sql<PuzzleCountRow> {
  return sql<PuzzleCountRow>`
    SELECT ${args.poolArrived ? 1 : 0} AS value
    FROM chess_puzzles
    WHERE deleted_at IS NULL
      AND ${puzzleNamespaceCondition(args.namespace)}
    ORDER BY id
    LIMIT 1
  `;
}
