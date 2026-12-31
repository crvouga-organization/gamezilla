import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const rating =
  'product/play/game-puzzle-shared/src/rate-puzzle-attempt-mutation.ts';
const batchRating =
  'product/play/game-puzzle-shared/src/batch-puzzle-rating.ts';
const race = 'tests/puzzle-rating-race.test.ts';
const score = 'tests/rate-puzzle-attempt.test.ts';
const mutants: readonly Mutant[] = [
  {
    id: 'tie-losing-attempt',
    file: rating,
    test: race,
    evidence: /\(fail\) a losing concurrent attempt/,
    find: 'if (created && !won)',
    replace: 'if (false)',
  },
  {
    id: 'reuse-key-across-puzzles',
    file: rating,
    test: race,
    evidence: /\(fail\) a losing attempt key/,
    find: 'first?.puzzle_id !== args.puzzleId',
    replace: 'first === undefined',
  },
  {
    id: 'overwrite-attempt-outcome',
    file: rating,
    test: race,
    evidence: /\(fail\) a losing attempt key/,
    find: 'first.kind !== args.outcome',
    replace: 'false',
  },
  {
    id: 'double-rate-replay',
    file: rating,
    test: race,
    evidence: /\(fail\) a duplicate solve paused/,
    find: 'if (!inserted) return false;',
    replace: 'if (false) return false;',
  },
  {
    id: 'accept-lost-profile-insert',
    file: rating,
    test: race,
    evidence: /\(fail\) concurrent first ratings/,
    find: 'if (inserted.changes !== 1)',
    replace: 'if (false)',
  },
  {
    id: 'overwrite-stale-rating',
    file: rating,
    test: race,
    evidence: /\(fail\) a stale rating/,
    find: 'AND rating = ${next.before.rating}',
    replace: 'AND 1 = 1',
  },
  {
    id: 'overwrite-stale-deviation',
    file: rating,
    test: race,
    evidence: /\(fail\) a stale rating/,
    find: 'AND rating_deviation = ${next.before.ratingDeviation}',
    replace: 'AND 1 = 1',
  },
  {
    id: 'overwrite-stale-volatility',
    file: rating,
    test: race,
    evidence: /\(fail\) a stale rating/,
    find: 'AND volatility_micros = ${next.before.volatilityMicros}',
    replace: 'AND 1 = 1',
  },
  {
    id: 'failed-win',
    file: batchRating,
    test: score,
    evidence: /\(fail\) .* > a contradictory result/,
    find: 'args.scorePermille !== 1000',
    replace: 'true',
  },
  {
    id: 'solved-loss',
    file: batchRating,
    test: score,
    evidence: /\(fail\) .* > a contradictory result/,
    find: 'args.scorePermille !== 0',
    replace: 'true',
  },
  {
    id: 'abandoned-draw',
    file: batchRating,
    test: score,
    evidence: /\(fail\) .* > a contradictory result/,
    find: 'args.scorePermille === 0',
    replace: 'true',
  },
  {
    id: 'use-claimed-strength',
    file: rating,
    test: score,
    evidence: /\(fail\) .* > a solved attempt that claims/,
    find: 'puzzleRating: catalogue.rating,',
    replace: 'puzzleRating: args.puzzleRating,',
  },
  {
    id: 'use-claimed-deviation',
    file: rating,
    test: score,
    evidence: /\(fail\) .* > a solved attempt that claims/,
    find: 'puzzleRatingDeviation: catalogue.ratingDeviation,',
    replace: 'puzzleRatingDeviation: args.puzzleRatingDeviation,',
  },
  {
    id: 'credit-missing-line',
    file: batchRating,
    test: score,
    evidence: /\(fail\) .* > a solved attempt with no matching/,
    find: 'if (!accepted) {',
    replace: 'if (false) {',
  },
  {
    id: 'reverse-score-delta',
    file: 'product/play/game-puzzle-shared/src/completion.ts',
    test: 'tests/completion.test.ts',
    evidence: /\(fail\) .* > a solved play reports/,
    find: 'event.ratingAfter - event.ratingBefore',
    replace: 'event.ratingBefore - event.ratingAfter',
  },
  {
    id: 'rate-repeat',
    file: 'product/play/game-puzzle-shared/src/completion.ts',
    test: 'tests/completion.test.ts',
    evidence: /\(fail\) .* > a repeat play of the same puzzle/,
    find: 'event !== undefined && first',
    replace: 'event !== undefined',
  },
];

export const campaign = {
  poolId: 'game-puzzle-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
