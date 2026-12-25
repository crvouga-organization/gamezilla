import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { scenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import {
  brokenReferences,
  catalogGaps,
  filesNamedIn,
} from '../src/catalog-check';
import { committedGroupOf } from '../src/catalog-files';
import { participationProblems, unexploredGames } from '../src/participation';
import { commandsIn } from '../src/repository-scan';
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
const CATALOGS = [scenarioCatalog([DICE], [])];
const REASON = 'It only draws pixels, which no simulated history can change.';
const FACTS = {
  rules: [DICE_SOURCE, 'product/play/cards-shared'],
  systems: ['a.ts'],
  commands: ['rollDice'],
  boundaries: ['platform/kv/kv-shared'],
  exists: (path: string) => path === 'here.test.ts',
};

const ROLLING = { ...DICE, id: 'commands/dice' };
const [IN_RANGE] = DICE.invariants;

test('every target, system, command and boundary is accounted for', () => {
  expect(catalogGaps()).toEqual([]);
});

test('an explored system and a faulted boundary need no excuse', () => {
  expect(
    participationProblems(
      {
        rules: {
          'product/play/cards-shared': {
            excluded: REASON,
            checkedBy: 'here.test.ts',
          },
        },
        systems: { 'a.ts': { exploredAs: 'dice' } },
        commands: { rollDice: { performedBy: { 'test/dice': ['restart'] } } },
        boundaries: {
          'platform/kv/kv-shared': {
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
        commands: {
          dealCards: {
            performedBy: { 'test/dice': ['deal'], 'test/cards': ['deal'] },
          },
        },
        boundaries: {
          'platform/kv/kv-shared': {
            exploredBy: ['test/dice', 'test/cards'],
            faults: ['partition'],
          },
        },
      },
      FACTS,
      CATALOGS
    )
  ).toEqual([
    'product/play/cards-shared is not classified: no target exercises these rules of a game, so say why none can and what checks them instead',
    `${DICE_SOURCE} is classified but needs no entry any more`,
    'a.ts is not classified: name the target system that explores it, or say why none can and what checks it instead',
    'gone.ts is classified but needs no entry any more',
    'b.ts is classified but needs no entry any more',
    'rollDice is not classified: no target performs it by itself, so name the targets and actions that perform this command, or say why none can and what checks it instead',
    'dealCards is classified but needs no entry any more',
    'b.ts is said to be checked by gone.test.ts, which is gone',
    'gone.ts is said to be explored as cards, but no target runs that system',
    'dealCards is said to be performed by deal, which test/dice does not have',
    'dealCards names test/cards, which is no target',
    'platform/kv/kv-shared names test/cards, which is no target',
    'platform/kv/kv-shared claims partition, which no named target injects',
  ]);
});

test('a command that a target performs by its own name needs no entry', () => {
  const performed = (actions: readonly string[]) =>
    participationProblems(
      { rules: {}, systems: {}, commands: {}, boundaries: {} },
      {
        ...FACTS,
        rules: [],
        systems: [],
        boundaries: [],
      },
      [
        scenarioCatalog(
          [
            {
              ...ROLLING,
              actions: actions.map((name) => ({
                name,
                overlaps: false,
                fault: null,
              })),
            },
          ],
          []
        ),
      ]
    );
  expect(performed(['rollDice'])).toEqual([]);
  expect(performed(['throwDice'])).toHaveLength(1);
});

test('a registered game that no target explores is a gap', () => {
  const catalogs = [
    scenarioCatalog([{ ...diceTarget(6), id: 'games/dice/rules' }], []),
  ];
  expect(unexploredGames(['dice', 'cards'], catalogs)).toEqual([
    'cards is a registered game, but no target explores it',
  ]);
});

test('commands are read from their definitions, and one without a name is refused', () => {
  const source = `
    export const roll = defineMutation({ name: 'rollDice', args: ROLL });
    export const throwAll = defineMutation<Throw>({
      args: THROW,
      name: 'throwDice',
    });
  `;
  expect(commandsIn('dice.ts', source)).toEqual(['rollDice', 'throwDice']);
  expect(() =>
    commandsIn('dice.ts', 'defineMutation({ name: nameOf(DICE) })')
  ).toThrow('dice.ts defines a command without a literal name');
});

describe('what a target says rests on files that exist', () => {
  const resting = (basis: string) =>
    brokenReferences(
      [
        scenarioCatalog(
          [
            {
              ...diceTarget(6),
              invariants: [{ ...present(IN_RANGE, 'an invariant'), basis }],
            },
          ],
          []
        ),
      ],
      (path) => path !== 'specs/dice/gone.feature'
    );

  test('sources that do not exist are gaps, named once', () => {
    const nowhere = scenarioCatalog(
      [{ ...diceTarget(6), sources: ['product/play/nowhere'] }],
      []
    );
    expect(
      brokenReferences(
        [nowhere, nowhere],
        (path) => path !== 'product/play/nowhere'
      )
    ).toEqual([
      'test/dice exercises product/play/nowhere, which does not exist',
    ]);
  });

  test('files in the folder of the first one need no folder', () => {
    expect(
      filesNamedIn(
        'product/games/chess/specs/moves.feature, draws.feature; the FIDE laws'
      )
    ).toEqual([
      'product/games/chess/specs/moves.feature',
      'product/games/chess/specs/draws.feature',
    ]);
  });

  test('an invariant names a file, and the file exists', () => {
    expect(resting('specs/dice/dice.feature: a die has six faces')).toEqual([]);
    expect(resting('everybody knows dice')).toEqual([
      'dice.in-range names no file that states it, only "everybody knows dice"',
    ]);
    expect(resting('specs/dice/dice.feature and gone.feature')).toEqual([
      'dice.in-range rests on specs/dice/gone.feature, which does not exist',
    ]);
  });
});

test('a target is found through its group', () => {
  expect(committedGroupOf('services/room')).toBe(scenarioGroup('services'));
  expect(committedGroupOf('services/nothing')).toBeNull();
  expect(() => scenarioGroup('nothing')).toThrow('no scenario group is named');
});
