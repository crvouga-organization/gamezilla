import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  puzzleCatalogueChannels,
  puzzleCatalogueTopic,
} from '@product/game-puzzle-shared/puzzle-catalogue';
import * as z from 'zod';
import { PUZZLE_POOL_PAGES } from './pool-pages';
import {
  PUZZLE_MIN_PLAYS,
  PUZZLE_MIN_POPULARITY,
  PUZZLE_POOL_RATING_CEILING,
  PUZZLE_RATING_BAND_SIZE,
} from './pool-ratings';
import {
  isPuzzleNamespace,
  puzzleNamespaceCondition,
} from './puzzle-namespace';

export const PUZZLE_POOL_BAND_ROW_LIMIT = 1500;
const PUZZLE_POOL_NEAREST_ROW_LIMIT = 100;

const namespaceParam = z
  .string()
  .refine(isPuzzleNamespace, 'not a puzzle namespace')
  .default('');

export const puzzleFeedPoolQuery = defineQuery({
  hydrates: ['chess_puzzles'],
  name: 'chessPuzzlePool',
  changesWith: 'followed',
  params: z
    .object({
      ratingMin: z
        .number()
        .int()
        .min(0)
        .max(PUZZLE_POOL_RATING_CEILING)
        .default(0),
      ratingMax: z
        .number()
        .int()
        .min(0)
        .max(PUZZLE_POOL_RATING_CEILING)
        .default(PUZZLE_POOL_RATING_CEILING),
      namespace: namespaceParam,
      page: z.number().int().min(0).lt(PUZZLE_POOL_PAGES).optional(),
    })
    .refine(
      (p) =>
        p.ratingMin <= p.ratingMax &&
        (p.page === undefined || p.namespace === '')
    ),
  sampleParams: {
    ratingMin: 0,
    ratingMax: PUZZLE_POOL_RATING_CEILING,
    namespace: '',
  },
  limit: PUZZLE_POOL_BAND_ROW_LIMIT,
  entryChannel: () => puzzleCatalogueChannels(),
  sharedCacheTopic: puzzleCatalogueTopic(),
  async run(ctx, { ratingMin, ratingMax, namespace, page = 0 }) {
    const columns = sql`id, fen, moves, rating, rating_deviation, popularity,
      nb_plays, themes, opening_tags, deleted_at`;
    const ns = puzzleNamespaceCondition(namespace);
    const band = sql`FROM chess_puzzles
      WHERE rating >= ${ratingMin} AND rating <= ${ratingMax}
        AND ${ns}`;
    const partition = sql`PARTITION BY FLOOR(rating / ${PUZZLE_RATING_BAND_SIZE})`;
    const order = sql`ORDER BY popularity IS NULL, popularity DESC,
      nb_plays IS NULL, nb_plays DESC, id ASC`;
    const query =
      namespace !== ''
        ? sql`SELECT ${columns} ${band} ${order}`
        : sql`
          SELECT ${columns}
          FROM (
            SELECT ${columns}, ROW_NUMBER() OVER (${partition} ORDER BY rating, id) AS ordinal,
              COUNT(*) OVER (${partition}) AS total
            ${band}
          ) AS ranked
          WHERE CASE WHEN CAST(total AS BIGINT) <= 320 THEN TRUE
            ELSE (CAST(ordinal AS BIGINT) - 1) % ${PUZZLE_POOL_PAGES} = ${page} END
          ${order}
        `;
    const rows = await ctx.db.query(query);
    return { chess_puzzles: rows.slice(0, PUZZLE_POOL_BAND_ROW_LIMIT) };
  },
});

function nearestRank(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  target: number
): number {
  const diff =
    Math.abs(Number(a['rating'] ?? 0) - target) -
    Math.abs(Number(b['rating'] ?? 0) - target);
  if (diff !== 0) return diff;
  const aid = String(a['id'] ?? '');
  const bid = String(b['id'] ?? '');
  return aid < bid ? -1 : aid > bid ? 1 : 0;
}

export const puzzleFeedNearestQuery = defineQuery({
  hydrates: ['chess_puzzles'],
  name: 'chessPuzzleNearest',
  changesWith: 'followed',
  params: z.object({
    rating: z.number().int().min(0).max(PUZZLE_POOL_RATING_CEILING).default(0),
    namespace: namespaceParam,
  }),
  sampleParams: { rating: 1500, namespace: '' },
  limit: PUZZLE_POOL_NEAREST_ROW_LIMIT,
  entryChannel: () => puzzleCatalogueChannels(),
  sharedCacheTopic: puzzleCatalogueTopic(),
  async run(ctx, { rating, namespace }) {
    const ns = puzzleNamespaceCondition(namespace);
    const selectCols = sql`
      SELECT
        id, fen, moves, rating, rating_deviation, popularity,
        nb_plays, themes, opening_tags, deleted_at
      FROM chess_puzzles
    `;
    const [above, below] = await Promise.all([
      ctx.db.query(sql`
        ${selectCols}
        WHERE rating >= ${rating}
          AND popularity >= ${PUZZLE_MIN_POPULARITY}
          AND nb_plays >= ${PUZZLE_MIN_PLAYS}
          AND ${ns}
        ORDER BY rating ASC, id ASC
      `),
      ctx.db.query(sql`
        ${selectCols}
        WHERE rating < ${rating}
          AND popularity >= ${PUZZLE_MIN_POPULARITY}
          AND nb_plays >= ${PUZZLE_MIN_PLAYS}
          AND ${ns}
        ORDER BY rating DESC, id ASC
      `),
    ]);
    const merged = [...above, ...below].sort((a, b) =>
      nearestRank(a, b, rating)
    );
    return { chess_puzzles: merged.slice(0, PUZZLE_POOL_NEAREST_ROW_LIMIT) };
  },
});
