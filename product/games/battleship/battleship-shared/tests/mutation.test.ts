import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign, leak } from './scripted-mutants';

test('Battleship privacy and move validation detect every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'expose-unsunk-ship',
      'expose-fleet-on-single-miss',
      'expose-fleet-on-miss',
      'target-own-fleet',
      'share-opponent-shot-history',
      'sink-on-first-hit',
      'expose-powered-hull',
      'hide-classic-sunk-hull',
      'forget-previous-hits',
      'accept-overlapping-fleet',
      'permit-repeated-target',
      'ignore-proposal-suffix',
      'recharge-spent-power',
      'retarget-spent-neighbour',
      'reuse-sunken-hull-hit',
      'skip-live-hull-validation',
      'skip-replay-hull-validation',
      'permit-repeat-sink',
      'accept-incomplete-volley',
      'reorder-volley',
      'replay-spent-power',
      'continue-winning-volley',
      'resolve-after-victory',
      'retain-turn-after-miss',
      'award-opponent-victory',
      'replay-after-victory',
    ])
  );
}, 30_000);
test('opening move validation alone cannot certify hidden fleet privacy', () => {
  expect(() =>
    verifyMutations({
      ...campaign,
      flags: [
        '--test-name-pattern',
        'opening move validation refuses fabricated outcomes',
      ],
      mutants: [leak],
    })
  ).toThrow('Surviving mutation expose-unsunk-ship');
}, 10_000);
