import {
  type ReleasedQuestion,
  releasedQuestionKey,
} from '@platform/sync-engine-results-shared/released-answers';
import {
  PUBLISHED_PAGE_START,
  type PublishedPageCursor,
} from '@product/game-puzzle-shared/content-query-scope';
import { puzzlePoolPageCount } from '@product/game-puzzle-shared/pool-pages';
import {
  PUZZLE_RATING_BAND_SIZE,
  type PuzzlePoolRange,
  puzzleNearestRating,
  puzzlePoolRangesForRating,
} from '@product/game-puzzle-shared/pool-ratings';
import { PUZZLE_RATING_LIMITS } from '@product/game-puzzle-shared/rating';
import type { GameDefinition } from '@product/spaces-shared/game';

export type PuzzlePoolNeed = {
  readonly bands: readonly PuzzlePoolRange[];
  readonly nearest: number;
};

export function puzzlePoolQuestions(
  namespace: string,
  { bands, nearest }: PuzzlePoolNeed,
  utcDay = 0
): readonly ReleasedQuestion[] {
  const scope = namespace === '' ? {} : { namespace };
  const pages = puzzlePoolPageCount(namespace);
  const page = pages > 0 ? utcDay % pages : 0;
  const pool = page !== 0 ? { page } : scope;
  return [
    ...bands.map((range) => ({
      name: 'chessPuzzlePool',
      params: { ...range, ...pool },
    })),
    { name: 'chessPuzzleNearest', params: { rating: nearest, ...scope } },
  ];
}

export function publishedContentQuestion(
  gameId: string,
  { beforeAt, beforeId }: PublishedPageCursor = PUBLISHED_PAGE_START
): ReleasedQuestion {
  return {
    name: 'puzzleContentPublished',
    params: { gameId, beforeAt, beforeId },
  };
}

function everyFeedRating(): readonly number[] {
  const steps = Math.ceil(
    (PUZZLE_RATING_LIMITS.max - PUZZLE_RATING_LIMITS.min) /
      PUZZLE_RATING_BAND_SIZE
  );
  return Array.from({ length: steps + 1 }, (_, step) =>
    Math.min(
      PUZZLE_RATING_LIMITS.min + step * PUZZLE_RATING_BAND_SIZE,
      PUZZLE_RATING_LIMITS.max
    )
  );
}

function everyPuzzlePoolQuestion(
  namespace: string
): readonly ReleasedQuestion[] {
  const questions: ReleasedQuestion[] = [];
  for (const rating of everyFeedRating()) {
    const targets = {
      bands: puzzlePoolRangesForRating(rating),
      nearest: puzzleNearestRating(rating),
    };
    for (let day = 0; day < puzzlePoolPageCount(namespace); day++) {
      questions.push(...puzzlePoolQuestions(namespace, targets, day));
    }
  }
  return [
    ...new Map(
      questions.map((question) => [releasedQuestionKey(question), question])
    ).values(),
  ];
}

export function releasedPuzzleQuestions(
  games: readonly Pick<GameDefinition, 'turnGame'>[]
): readonly ReleasedQuestion[] {
  return games.flatMap(({ turnGame }) => {
    const feed = turnGame?.capabilities.puzzles;
    return feed === undefined ? [] : everyPuzzlePoolQuestion(feed.namespace);
  });
}

export function publicPuzzleQuestions(
  games: readonly Pick<GameDefinition, 'id' | 'puzzlePacks'>[]
): readonly ReleasedQuestion[] {
  return games.flatMap(({ id, puzzlePacks }) =>
    puzzlePacks === undefined ? [] : [publishedContentQuestion(id)]
  );
}
