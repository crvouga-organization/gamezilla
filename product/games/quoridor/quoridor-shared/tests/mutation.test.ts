import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign, occupied } from './scripted-mutants';

test('Quoridor walls, jumps and replay detect every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'land-on-occupied-pawn',
      'allow-diagonals-before-jump',
      'ignore-occupied-landing',
      'jump-through-approach-wall',
      'jump-through-exit-wall',
      'lose-left-diagonal',
      'allow-horizontal-overlap',
      'forbid-vertical-endpoints',
      'allow-wall-crossings',
      'ignore-trapped-opponents',
      'ignore-fourth-route',
      'check-before-placement',
      'shorten-wall-span',
      'allow-reverse-crossings',
      'route-to-wrong-hill',
      'keep-spent-wall',
      'allow-sixth-hill-wall',
      'allow-voluntary-pass',
      'allow-out-of-turn-action',
      'advertise-foreign-actions',
      'expose-foreign-history',
      'replay-future-ply',
      'accept-fractional-ply',
      'discard-illegal-replay-step',
      'credit-next-seat',
      'rewrite-move-origin',
      'miss-hill-victory',
      'miss-north-victory',
    ])
  );
}, 30_000);

test('wall placement alone cannot certify pawn jumps', () => {
  expect(() =>
    verifyMutations({
      ...campaign,
      flags: ['--test-name-pattern', 'wall placement and shortest paths match'],
      mutants: [occupied],
    })
  ).toThrow('Surviving mutation land-on-occupied-pawn');
}, 10_000);
