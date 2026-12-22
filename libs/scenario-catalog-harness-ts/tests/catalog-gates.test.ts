import { describe, expect, test } from 'bun:test';
import { catalogGaps } from '../src/catalog-check';
import { committedGroupOf } from '../src/catalog-files';
import { targetProblems } from '../src/catalog-problems';
import { groupCatalog } from '../src/group-catalog';
import { participationProblems } from '../src/participation';
import { unrecordedRegressions } from '../src/regression-records';
import { scenarioGroup } from '../src/scenario-groups';
import { diceTarget } from './dice-target';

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

test('every target, system and boundary is accounted for', async () => {
  expect(await catalogGaps()).toEqual([]);
});

describe('what cannot be explored says so', () => {
  const facts = {
    systems: ['a.ts'],
    boundaries: ['pkgs/kv-root-shared-ts'],
    exists: (path: string) => path === 'here.test.ts',
  };

  test('an explored system and a faulted boundary need no excuse', () => {
    expect(
      participationProblems(
        {
          systems: { 'a.ts': { exploredAs: 'dice' } },
          boundaries: {
            'pkgs/kv-root-shared-ts': {
              exploredBy: ['test/dice'],
              faults: ['process-restart'],
            },
          },
        },
        facts,
        CATALOGS
      )
    ).toEqual([]);
  });

  test('new, vanished and unproven entries are gaps', () => {
    expect(
      participationProblems(
        {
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
        facts,
        CATALOGS
      )
    ).toEqual([
      'a.ts is not classified: name the target system that explores it, or say why none can and what checks it instead',
      'gone.ts is classified but no longer exists',
      'b.ts is classified but no longer exists',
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
