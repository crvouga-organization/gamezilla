import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { puzzleCampaign } from './scripted-mutants';

test('puzzle outcome, rating and rollback invariants detect every scripted mutation', () => {
  expect(verifyMutations(puzzleCampaign)).toEqual(
    new Set([
      'tie-losing-attempt',
      'reuse-key-across-puzzles',
      'overwrite-attempt-outcome',
      'double-rate-replay',
      'accept-lost-profile-insert',
      'overwrite-stale-rating',
      'overwrite-stale-deviation',
      'overwrite-stale-volatility',
      'failed-win',
      'solved-loss',
      'abandoned-draw',
      'use-claimed-strength',
      'use-claimed-deviation',
      'credit-missing-line',
      'reverse-score-delta',
      'rate-repeat',
    ])
  );
}, 180_000);
