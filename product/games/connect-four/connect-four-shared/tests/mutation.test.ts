import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { scoring, variantCampaign } from './scripted-mutants';

test('the variant model detects every scripted rules mutation', () => {
  expect(verifyMutations(variantCampaign)).toEqual(
    new Set([
      'award-opponent-point',
      'permit-out-of-turn-drop',
      'permit-opponent-pop',
      'skip-next-round-rotation',
      'miss-descending-diagonal',
      'continue-after-series-win',
    ])
  );
}, 30_000);

test('a syntax-only replay suite cannot certify a scoring change', () => {
  expect(() =>
    verifyMutations({
      ...variantCampaign,
      mutants: [{ ...scoring, test: 'tests/retained-position.test.ts' }],
    })
  ).toThrow('Surviving mutation award-opponent-point');
}, 10_000);
