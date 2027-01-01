import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign, queen } from './scripted-mutants';

test('Hearts scoring detects every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'undercharge-classic-queen',
      'use-classic-spot-queen',
      'undercharge-spot-hearts',
      'off-suit-can-win',
      'charge-incomplete-trick',
      'charge-incomplete-trick-in-taken-points',
      'charge-leader-instead-of-winner',
      'charge-leader-instead-of-winner-in-taken-points',
      'overwrite-previous-tricks',
      'overwrite-previous-tricks-in-taken-points',
      'charge-shooter-after-add',
      'charge-shooter',
      'ignore-first-seat-moon',
      'use-classic-spot-moon',
      'continue-single-deal',
      'miss-exact-target',
      'discard-cumulative-scores',
      'lose-tied-winners',
      'lose-tied-winners-after-moon-choice',
      'permit-any-opening-lead',
      'allow-reneging',
      'allow-opening-queen-discard',
      'allow-first-trick-queen-discard',
      'block-forced-penalty-discard',
      'misreport-open-lead-restriction',
      'lead-unbroken-hearts',
    ])
  );
}, 30_000);

test('opening move validation alone cannot certify the queen penalty', () => {
  expect(() =>
    verifyMutations({
      ...campaign,
      flags: ['--test-name-pattern', 'opening proposals respect suit'],
      mutants: [queen],
    })
  ).toThrow('Surviving mutation undercharge-classic-queen');
}, 10_000);
