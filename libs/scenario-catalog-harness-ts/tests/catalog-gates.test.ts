import { describe, expect, test } from 'bun:test';
import { catalogGaps } from '../src/catalog-check';
import { committedGroupOf } from '../src/catalog-files';
import { filesNamedIn, targetProblems } from '../src/catalog-problems';
import { groupCatalog } from '../src/group-catalog';
import { participationProblems } from '../src/participation';
import { unrecordedRegressions } from '../src/regression-records';
import { scenarioGroup } from '../src/scenario-groups';
import { DICE_SOURCE, diceTarget } from './dice-target';

const DICE = {
  ...diceTarget(6),
  system: 'dice',
  actions: [
    {
      name: 'restart',
      overlaps: false,
      fault: {
        fault: 'process-restart',
        boundary: 'server',
        level: 'ordinary',
        contract: 'A server can restart at any time.',
      },
    },
  ],
} as const;
const CATALOGS = [groupCatalog('test', [DICE], [])];
const REASON = 'It only draws pixels, which no simulated history can change.';
const FACTS = {
  rules: [DICE_SOURCE, 'libs/cards-shared-ts'],
  systems: ['a.ts'],
  boundaries: ['pkgs/kv-root-shared-ts'],
  exists: (path: string) => path === 'here.test.ts',
};

test('every target, system and boundary is accounted for', async () => {
  expect(await catalogGaps()).toEqual([]);
});

describe('what cannot be explored says so', () => {
  test('an explored system and a faulted boundary need no excuse', () => {
    expect(
      participationProblems(
        {
          rules: {
            'libs/cards-shared-ts': {
              excluded: REASON,
              checkedBy: 'here.test.ts',
            },
          },
          systems: { 'a.ts': { exploredAs: 'dice' } },
          boundaries: {
            'pkgs/kv-root-shared-ts': {
              exploredBy: ['test/dice'],
              faults: ['process-restart'],
            },
          },
        },
        FACTS,
        CATALOGS
      )
    ).toEqual([]);
  });

  test('new, vanished and unproven entries are gaps', () => {
    expect(
      participationProblems(
        {
          rules: {
            [DICE_SOURCE]: { excluded: REASON, checkedBy: 'here.test.ts' },
          },
          systems: {
            'gone.ts': { exploredAs: 'cards' },
            'b.ts': { excluded: REASON, checkedBy: 'gone.test.ts' },
          },
          boundaries: {
            'pkgs/kv-root-shared-ts': {
              exploredBy: ['test/dice', 'test/cards'],
              faults: ['partition'],
            },
          },
        },
        FACTS,
        CATALOGS
      )
    ).toEqual([
      'libs/cards-shared-ts is not classified: no target exercises these rules of a game, so say why none can and what checks them instead',
      `${DICE_SOURCE} is classified but needs no entry any more`,
      'a.ts is not classified: name the target system that explores it, or say why none can and what checks it instead',
      'gone.ts is classified but needs no entry any more',
      'b.ts is classified but needs no entry any more',
      'b.ts is said to be checked by gone.test.ts, which is gone',
      'gone.ts is said to be explored as cards, but no target runs that system',
      'pkgs/kv-root-shared-ts names test/cards, which is no target',
      'pkgs/kv-root-shared-ts claims partition, which no named target injects',
    ]);
  });
});

test('targets that contradict each other or point nowhere are gaps', () => {
  const [claim] = DICE.invariants;
  if (claim === undefined) throw new Error('the fixture has an invariant');
  expect(
    targetProblems({
      targets: [
        diceTarget(6),
        {
          ...diceTarget(6),
          sources: ['libs/nowhere'],
          invariants: [{ ...claim, contract: 'A die shows one to eight.' }],
        },
      ],
      exists: (path) => path !== 'libs/nowhere',
    })
  ).toEqual([
    'test/dice names 2 targets',
    'invariant dice.in-range means different things on different targets',
    'test/dice exercises libs/nowhere, which does not exist',
  ]);
});

test('an invariant rests on files that can be opened', () => {
  expect(
    filesNamedIn('specs/chess/moves.feature, draws.feature; the FIDE laws')
  ).toEqual(['specs/chess/moves.feature', 'specs/chess/draws.feature']);
  const [claim] = DICE.invariants;
  if (claim === undefined) throw new Error('the fixture has an invariant');
  const resting = (basis: string) =>
    targetProblems({
      targets: [{ ...diceTarget(6), invariants: [{ ...claim, basis }] }],
      exists: (path) => path !== 'specs/dice/gone.feature',
    });
  expect(resting('specs/dice/dice.feature: a die has six faces')).toEqual([]);
  expect(resting('everybody knows dice')).toEqual([
    'dice.in-range names no file that states it, only "everybody knows dice"',
  ]);
  expect(resting('specs/dice/dice.feature and gone.feature')).toEqual([
    'dice.in-range rests on specs/dice/gone.feature, which does not exist',
  ]);
});

test('a regression case without a known bug, or with another one, is a gap', () => {
  const tests = new Map([
    ['kept', 'here/kept.json'],
    ['moved', 'elsewhere/moved.json'],
  ]);
  expect(
    unrecordedRegressions(
      [
        { id: 'kept', path: 'here/kept.json' },
        { id: 'moved', path: 'here/moved.json' },
        { id: 'new', path: 'here/new.json' },
      ],
      (id) => tests.get(id) ?? null
    )
  ).toEqual([
    'libs/tools-harness-ts/goal/known-bugs/moved.json points to elsewhere/moved.json instead of here/moved.json',
    'here/new.json has no entry in libs/tools-harness-ts/goal/known-bugs',
  ]);
});

test('a target is found through its group', () => {
  expect(committedGroupOf('services/room')).toBe(scenarioGroup('services'));
  expect(committedGroupOf('services/nothing')).toBeNull();
  expect(() => scenarioGroup('nothing')).toThrow('no scenario group is named');
});
