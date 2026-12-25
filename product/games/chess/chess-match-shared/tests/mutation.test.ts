import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { chessCampaign } from './scripted-mutants';

test('chess setup, replay and adjudication reject every scripted mutation', () => {
  expect(verifyMutations(chessCampaign)).toEqual(
    new Set([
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
    ])
  );
}, 30000);
