import { expect, test } from 'bun:test';
import {
  type ReleasedQuestion,
  releasedQuestionKey,
} from '@platform/sync-engine-results-shared/released-answers';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import {
  COMMUNITY_PUZZLE_QUESTIONS,
  PUBLIC_QUESTIONS,
  SETTINGS_QUESTION,
} from '@product/app-shell-shared/public-questions';
import { RELEASED_QUESTIONS } from '@product/app-shell-shared/released-questions';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  puzzleNearestRating,
  puzzlePoolRangesForRating,
} from '@product/game-puzzle-shared/pool-ratings';
import { PUZZLE_RATING_LIMITS } from '@product/game-puzzle-shared/rating';
import {
  publicPuzzleQuestions,
  puzzlePoolQuestions,
} from '@product/puzzle-import-shared/puzzle-questions';

const QUESTIONS_FOR_EVERYONE = [...RELEASED_QUESTIONS, ...PUBLIC_QUESTIONS];

const RELEASED = new Set(RELEASED_QUESTIONS.map(releasedQuestionKey));

const isReleased = (question: ReleasedQuestion): boolean =>
  RELEASED.has(releasedQuestionKey(question));

test('every question with an answer for everyone is one the app can ask', async () => {
  for (const { name, params } of QUESTIONS_FOR_EVERYONE) {
    const schema = APP_QUERIES[name]?.params;
    if (schema === undefined) throw new Error(`${name} takes no parameters`);
    const asked = await parseStandardSchema(schema, params);
    expect(asked).toMatchObject({ ok: true, value: params });
  }
  for (const questions of [RELEASED_QUESTIONS, PUBLIC_QUESTIONS])
    expect(new Set(questions.map(releasedQuestionKey)).size).toBe(
      questions.length
    );
});

test('only the settings are both released and asked live', () => {
  expect(PUBLIC_QUESTIONS.filter(isReleased)).toEqual([SETTINGS_QUESTION]);
});

test('a puzzle feed at any rating reads only released pools', () => {
  const namespaces = GAME_DEFINITIONS.flatMap(({ turnGame }) => {
    const feed = turnGame?.capabilities.puzzles;
    return feed === undefined ? [] : [feed.namespace];
  });
  expect(namespaces.length).toBeGreaterThan(0);
  const ratings = Array.from(
    { length: PUZZLE_RATING_LIMITS.max - PUZZLE_RATING_LIMITS.min + 1 },
    (_, step) => PUZZLE_RATING_LIMITS.min + step
  );
  const asked = namespaces.flatMap((namespace) =>
    ratings.flatMap((rating) =>
      puzzlePoolQuestions(namespace, {
        bands: puzzlePoolRangesForRating(rating),
        nearest: puzzleNearestRating(rating),
      })
    )
  );
  expect(asked.filter((question) => !isReleased(question))).toEqual([]);
});

test('anyone can ask for the newest published puzzles of every game with packs', () => {
  const published = publicPuzzleQuestions(GAME_DEFINITIONS);

  expect(published.length).toBeGreaterThan(0);
  expect(
    COMMUNITY_PUZZLE_QUESTIONS.map(releasedQuestionKey).toSorted()
  ).toEqual(published.map(releasedQuestionKey).toSorted());
});

test('each daily chess selection reads four static files and cycles through the whole band', () => {
  const rating = 1500;
  const targets = {
    bands: puzzlePoolRangesForRating(rating),
    nearest: puzzleNearestRating(rating),
  };
  const asked = Array.from({ length: 16 }, (_, day) =>
    puzzlePoolQuestions('', targets, day)
  );
  for (const params of targets.bands) {
    expect(isReleased({ name: 'chessPuzzlePool', params })).toBe(true);
  }
  for (const questions of asked) {
    expect(questions).toHaveLength(4);
    expect(questions.every(isReleased)).toBe(true);
  }
  expect(new Set(asked.flat().map(releasedQuestionKey)).size).toBe(16 * 3 + 1);
  expect(puzzlePoolQuestions('', targets, 16)).toEqual(
    puzzlePoolQuestions('', targets, 0)
  );
  expect(puzzlePoolQuestions('pile/', targets, 1)).toEqual(
    puzzlePoolQuestions('pile/', targets, 2)
  );
});
