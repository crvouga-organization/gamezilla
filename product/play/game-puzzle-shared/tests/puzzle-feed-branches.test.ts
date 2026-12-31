import { expect, test } from 'bun:test';
import { puzzleFeedSettingsQuery } from '@product/game-puzzle-shared/profile-query';
import {
  clampPuzzleFeedRating,
  DEFAULT_PUZZLE_FEED_CONFIG,
  resolveEffectivePuzzleRating,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import {
  buildPuzzleBandCountSql,
  buildPuzzlePoolArrivalReadSql,
  buildPuzzleTotalCountSql,
} from '@product/game-puzzle-shared/puzzle-feed-sql';
import { DEFAULT_PUZZLE_RATING_STATE } from '@product/game-puzzle-shared/rating';
import { createDeferredGamePuzzleSub } from '@product/game-puzzle-shared/sub';

test('a non-finite feed rating falls back to the default', () => {
  expect(clampPuzzleFeedRating(Number.NaN)).toBe(
    DEFAULT_PUZZLE_RATING_STATE.rating
  );
  expect(clampPuzzleFeedRating(Number.POSITIVE_INFINITY)).toBe(
    DEFAULT_PUZZLE_RATING_STATE.rating
  );
});

test('a custom feed rating is clamped to the published limits', () => {
  expect(
    resolveEffectivePuzzleRating({
      config: {
        ...DEFAULT_PUZZLE_FEED_CONFIG,
        mode: 'custom',
        customRating: 9999,
      },
      profileRating: 1500,
    })
  ).toBe(clampPuzzleFeedRating(9999));
});

test('feed count builders produce their queries', () => {
  expect(buildPuzzleTotalCountSql('chess/').strings.join(' ')).toContain(
    'chess_puzzles'
  );
  expect(
    buildPuzzleBandCountSql({
      namespace: 'chess/',
      rating: 1500,
      halfWindow: null,
    }).strings.join(' ')
  ).toContain('chess_puzzles');
  expect(
    buildPuzzlePoolArrivalReadSql({
      namespace: 'chess/',
      poolArrived: true,
    }).strings.join(' ')
  ).toContain('FROM chess_puzzles');
  expect(
    buildPuzzlePoolArrivalReadSql({ namespace: 'chess/', poolArrived: false })
      .values
  ).toContain(0);
});

test('the settings query runs against the actor rows', async () => {
  const result = await puzzleFeedSettingsQuery.run(
    {
      db: { query: async () => [] },
      env: {
        actorId: 'alice',
        deviceId: 'device',
        accountId: null,
        isAnon: false,
        now: () => new Date('2026-12-09T00:00:00.000Z'),
      },
    },
    {}
  );
  expect(result).toEqual({ chess_puzzle_feed_settings: [] });
});

test('a deferred puzzle sub resolves its content mutations', async () => {
  const sub = createDeferredGamePuzzleSub({
    catalog: { byId: () => undefined },
    ensureCatalog: async () => undefined,
  });
  const mutations = await sub.mutations();
  expect(mutations.length).toBeGreaterThan(0);
});
