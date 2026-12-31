import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  puzzleCatalogueChannels,
  puzzleCatalogueTopic,
} from '@product/game-puzzle-shared/puzzle-catalogue';
import * as z from 'zod';
import {
  PUZZLE_MIN_PLAYS,
  PUZZLE_MIN_POPULARITY,
  PUZZLE_POOL_RATING_CEILING,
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
    })
    .refine((p) => p.ratingMin <= p.ratingMax),
  sampleParams: {
    ratingMin: 0,
    ratingMax: PUZZLE_POOL_RATING_CEILING,
    namespace: '',
  },
  limit: PUZZLE_POOL_BAND_ROW_LIMIT,
  entryChannel: () => puzzleCatalogueChannels(),
  sharedCacheTopic: puzzleCatalogueTopic(),
  async run(ctx, { ratingMin, ratingMax, namespace }) {
    const rows = await ctx.db.query(sql`
      SELECT
        id, 
        fen, 
        moves, 
        rating, 
        rating_deviation, 
        popularity,
        nb_plays, 
        themes, 
        opening_tags,
        deleted_at
      FROM chess_puzzles
      WHERE rating >= ${ratingMin}
        AND rating <= ${ratingMax}
        AND ${puzzleNamespaceCondition(namespace)}
      ORDER BY popularity DESC NULLS LAST, nb_plays DESC NULLS LAST, id ASC
`);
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
