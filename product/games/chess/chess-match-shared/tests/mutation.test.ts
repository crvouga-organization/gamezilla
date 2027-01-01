import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('chess setup, replay and adjudication reject every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'recognize-other-turn',
      'king-capture',
      'phantom-castle',
      'ignore-pawn-clock',
      'move-after-fifty',
      'move-with-insufficient-material',
      'draw-before-mate',
      'invert-timeout-material',
      'replace-setup',
      'accept-fractional-ply',
      'discard-action-mismatch',
      'ignore-position-mismatch',
      'rewrite-first-position',
      'chess960-foreign-history',
      'chess960-castle-through-check',
      'chess960-keep-lost-rights',
      'chess960-switch-mid-game',
    ])
  );
}, 30000);
