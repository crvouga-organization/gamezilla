import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { scenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import {
  brokenReferences,
  catalogGaps,
  filesNamedIn,
  proofGaps,
  targetGaps,
} from '../src/catalog-check';
import { committedGroupOf } from '../src/catalog-files';
import { participationProblems, unexploredGames } from '../src/participation';
import { commandsIn } from '../src/repository-scan';
import { scenarioGroup } from '../src/scenario-groups';
import { scenarioInventory } from '../src/scenario-inventory';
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

test('fault coverage requires an unambiguous action and a proven rule', () => {
  const catalog = scenarioCatalog(
    [{ ...DICE, mechanisms: ['fault-injection'] }],
    []
  );
  const gap = 'test/dice needs a proven settled invariant after faults';
  expect(targetGaps(catalog)).toEqual([gap]);
  const rule = present(IN_RANGE, 'a rule');
  const recovery = { ...rule, id: 'dice.restored', timing: 'settled' } as const;
  const withRecovery = (trust: 'proven' | 'provisional') =>
    scenarioCatalog(
      [
        {
          ...DICE,
          mechanisms: ['fault-injection'],
          invariants: [rule, { ...recovery, trust }],
        },
      ],
      []
    );
  expect(targetGaps(withRecovery('provisional'))).toEqual([gap]);
  expect(targetGaps(withRecovery('proven'))).toEqual([]);
  expect(targetGaps(scenarioCatalog([diceTarget(6)], []))).toEqual([]);
  expect(
    targetGaps({
      ...catalog,
      faults: [...catalog.faults, ...catalog.faults],
      invariants: {},
    })
  ).toEqual([
    'test/dice needs one fault definition for action restart',
    'test/dice has no definition for dice.in-range',
    'test/dice has no proven invariant',
  ]);
  const empty = scenarioCatalog(
    [
      {
        ...diceTarget(6),
        mechanisms: ['fault-injection'],
        invariants: [{ ...present(IN_RANGE, 'a rule'), trust: 'provisional' }],
      },
    ],
    []
  );
  expect(targetGaps(empty)).toEqual([
    'test/dice fault-injection must match its declared faults and networks',
    'test/dice has no proven invariant',
  ]);
});

test('every scenario group shows in its own tests that each rule can fail', () => {
  const group = { home: 'product/dice-harness', targets: 'DICE_TARGETS' };
  const proof = {
    source: 'everyRuleCanFail(DICE_TARGETS, DICE_DEFECTS);',
    command: 'bun test tests/proven-rules.test.ts',
  };
  const unproven = [
    'product/dice-harness must show in tests/proven-rules.test.ts that planted defects break every rule: everyRuleCanFail(DICE_TARGETS, defects)',
  ];
  expect(proofGaps(group, proof)).toEqual([]);
  expect(proofGaps(group, { ...proof, source: null })).toEqual(unproven);
  expect(
    proofGaps(group, { ...proof, source: 'everyRuleCanFail([], []);' })
  ).toEqual(unproven);
  expect(proofGaps(group, { ...proof, command: 'bun test other' })).toEqual([
    'product/dice-harness must run tests/proven-rules.test.ts in its test script',
  ]);
});

test('the inventory indexes shared claims once and distinguishes targets without injection', () => {
  const second = { ...diceTarget(6), id: 'test/other-die' };
  const network = {
    ...second,
    id: 'test/remote-die',
    networks: {
      ordinary: [
        {
          latencyMeanMs: 10,
          latencyJitterMs: 0,
          dropProbability: 0.1,
          duplicateProbability: 0,
          reorderWindowMs: 0,
          partitionProbability: 0,
          healProbability: 0,
        },
      ],
    },
  };
  const { summary, invariants } = scenarioInventory([
    ...CATALOGS,
    scenarioCatalog([second], []),
    scenarioCatalog([network], []),
  ]);
  expect(summary).toEqual({
    targets: 3,
    invariants: 1,
    proven: 1,
    faultActions: 1,
    withoutFaults: [second.id],
  });
  expect(invariants).toMatchObject([
    {
      id: 'dice.in-range',
      targets: [DICE.id, second.id, network.id],
      basis: IN_RANGE?.basis,
    },
  ]);
});

test('an explored system and a faulted boundary need no excuse', () => {
  expect(
    participationProblems(
      {
        withoutFaults: {},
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
        withoutFaults: {},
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

test('a fault-free target needs a current reason and a test until it gains injection', () => {
  const catalog = scenarioCatalog([diceTarget(6)], []);
  const facts = {
    ...FACTS,
    rules: [],
    systems: [],
    commands: [],
    boundaries: [],
  };
  const empty = {
    rules: {},
    systems: {},
    commands: {},
    boundaries: {},
    withoutFaults: {},
  };
  const explained = {
    ...empty,
    withoutFaults: {
      [DICE.id]: { excluded: REASON, checkedBy: 'here.test.ts' },
    },
  };
  expect(participationProblems(empty, facts, [catalog])).toHaveLength(1);
  expect(participationProblems(explained, facts, [catalog])).toEqual([]);
  expect(
    participationProblems(explained, { ...facts, exists: () => false }, [
      catalog,
    ])
  ).toEqual(['test/dice is said to be checked by here.test.ts, which is gone']);
  expect(participationProblems(explained, facts, CATALOGS)).toEqual([
    'test/dice is classified but needs no entry any more',
  ]);
});

test('a command that a target performs by its own name needs no entry', () => {
  const performed = (actions: readonly string[]) =>
    participationProblems(
      {
        rules: {},
        systems: {},
        commands: {},
        boundaries: {},
        withoutFaults: {
          [ROLLING.id]: { excluded: REASON, checkedBy: 'here.test.ts' },
        },
      },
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

test('an action name shared by two targets cannot borrow the other target’s fault', () => {
  const lost = {
    ...DICE,
    id: 'test/cards',
    actions: [
      {
        ...DICE.actions[0],
        fault: {
          ...DICE.actions[0].fault,
          fault: 'memory-loss',
          boundary: 'hand',
        },
      },
    ],
  } as const;
  const catalog = scenarioCatalog([DICE, lost], []);
  expect(scenarioCatalog([lost, DICE], [])).toEqual(catalog);
  const path = 'platform/kv/kv-shared';
  expect(
    participationProblems(
      {
        rules: {},
        withoutFaults: {},
        systems: {},
        commands: {},
        boundaries: {
          [path]: { exploredBy: ['test/dice'], faults: ['memory-loss'] },
        },
      },
      { ...FACTS, rules: [], systems: [], commands: [] },
      [catalog]
    )
  ).toEqual([`${path} claims memory-loss, which no named target injects`]);
});
