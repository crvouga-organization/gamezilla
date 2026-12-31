import { describe, expect, test } from 'bun:test';
import {
  REPLAY_SCHEMA,
  REPLAY_VERSION,
} from '@platform/deterministic-scenario-shared/replay';
import { scenarioId } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import type { ScenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import { scenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import { readCatalog, readEarlierCatalog } from '../src/catalog-format';
import type { Retirement } from '../src/coverage-ratchet';
import { coverageLosses, readRetirements } from '../src/coverage-ratchet';
import { diceTarget } from './dice-target';

const RESTART = {
  fault: 'process-restart',
  boundary: 'server',
  level: 'ordinary',
  contract: 'A server can restart at any time.',
} as const;

const FULL: ScenarioTarget = {
  ...diceTarget(6),
  fidelities: ['in-process', 'localhost'],
  actions: [
    { name: 'roll', fault: null, overlaps: false },
    { name: 'restart', fault: RESTART, overlaps: false },
  ],
};

const NO_GAPS = {
  actions: {},
  observations: {},
  noise: {},
  network: null,
  time: null,
};

function sevenWasRolled(shown = 7): RegressionCase {
  return regressionCase({
    id: 'seven-was-rolled',
    summary: 'A die showed seven.',
    invariant: 'dice.in-range',
    issue: null,
    failedAt: '0'.repeat(40),
    minimumSteps: 0,
    replay: {
      schema: REPLAY_SCHEMA,
      version: REPLAY_VERSION,
      fingerprint: 'feedfacefeedface',
      scenario: {
        target: 'test/dice',
        fidelity: 'in-process',
        seed: 1,
        input: shown,
        network: null,
        steps: [],
        decisions: {
          schedule: { rest: 'first', picks: [] },
          network: { rest: 'reliable', picks: [] },
        },
      },
    },
  });
}

function catalog(
  changes: Partial<ScenarioTarget> = {},
  corpus: readonly RegressionCase[] = [sevenWasRolled()]
): ScenarioCatalog {
  return scenarioCatalog([{ ...FULL, ...changes }], corpus);
}

const EARLIER = readEarlierCatalog(catalog());

function losses(
  after: readonly ScenarioCatalog[],
  retirements: readonly Retirement[] = []
): readonly string[] {
  return coverageLosses([EARLIER], after.map(readEarlierCatalog), retirements);
}

test('a catalog survives being written and read', () => {
  const written = catalog();
  expect(readCatalog(JSON.parse(JSON.stringify(written)))).toEqual(written);
  expect(written.faults).toEqual([{ action: 'restart', ...RESTART }]);
});

test('step checks also run after recovery, but settled checks miss intermediate steps', () => {
  const settled = catalog({
    invariants: FULL.invariants.map((rule) => ({
      ...rule,
      timing: 'settled',
    })),
  });
  expect(coverageLosses([readEarlierCatalog(settled)], [EARLIER], [])).toEqual(
    []
  );
  expect(losses([settled])).toEqual([
    'invariant dice.in-range is judged at every step',
  ]);
});

describe('coverage cannot shrink unnoticed', () => {
  test('adding coverage is no loss', () => {
    const another = { ...sevenWasRolled(), id: 'another' };
    expect(losses([catalog(), scenarioCatalog([], [another])])).toEqual([]);
  });

  test.each<[string, ScenarioCatalog, readonly string[]]>([
    [
      'a command',
      catalog({ actions: FULL.actions.slice(1) }),
      ['target test/dice performs roll'],
    ],
    [
      'a fault',
      catalog({ actions: FULL.actions.slice(0, 1) }),
      ['target test/dice performs restart', 'target test/dice injects restart'],
    ],
    [
      'an invariant',
      catalog({ invariants: [] }),
      ['target test/dice checks dice.in-range', 'invariant dice.in-range'],
    ],
    [
      'the severity of an invariant',
      catalog({
        invariants: FULL.invariants.map((known) => ({
          ...known,
          severity: 'low',
        })),
      }),
      ['invariant dice.in-range is high'],
    ],
    ['a regression case', catalog({}, []), ['regression seven-was-rolled']],
    [
      'what a regression case replays',
      catalog({}, [sevenWasRolled(6)]),
      [
        `regression seven-was-rolled replays ${scenarioId(sevenWasRolled().replay.scenario)} for at least 0 steps`,
      ],
    ],
  ])('losing %s is reported', (_what, after, expected) => {
    expect(losses([after])).toEqual([...expected]);
  });

  test('losing a target is one loss, however much it covered', () => {
    expect(losses([scenarioCatalog([], [sevenWasRolled()])])).toEqual([
      'target test/dice',
      'invariant dice.in-range',
    ]);
  });
});

describe('what runs on a real stack cannot shrink unnoticed either', () => {
  test.each<[string, ScenarioCatalog, readonly string[]]>([
    [
      'a fidelity',
      catalog({ fidelities: ['in-process'] }),
      [
        'target test/dice runs localhost',
        'target test/dice performs restart localhost',
        'target test/dice injects restart localhost',
        'target test/dice performs roll localhost',
        'target test/dice checks dice.in-range localhost',
      ],
    ],
    [
      'a command that no longer runs on the real stack',
      catalog({
        gaps: {
          localhost: { ...NO_GAPS, actions: { roll: 'it never lands there' } },
        },
      }),
      ['target test/dice performs roll localhost'],
    ],
    [
      'an invariant that is no longer seen on the real stack',
      catalog({
        gaps: {
          localhost: {
            ...NO_GAPS,
            observations: { 'dice.in-range': 'the die is out of sight' },
          },
        },
      }),
      ['target test/dice checks dice.in-range localhost'],
    ],
  ])('losing %s is reported', (_what, after, expected) => {
    expect(losses([after])).toEqual([...expected]);
  });
});

test('a catalog written before a field existed can still be compared', () => {
  const target = catalog().targets['test/dice'];
  if (!target) throw new Error('Missing dice fixture');
  const { gaps: _gaps, ...older } = target;
  const before = readEarlierCatalog({
    ...catalog(),
    targets: { 'test/dice': older },
    somethingElse: 1,
  });
  expect(coverageLosses([before], [EARLIER], [])).toEqual([]);
  expect(coverageLosses([before], [], [])).toContain('target test/dice');
});

test('a retirement with a reason and evidence is accepted', () => {
  const retirements = readRetirements([
    {
      retired: 'target test/dice',
      reason: 'The die was replaced by a deck, which has its own target.',
      evidence:
        'product/developer-tools/scenario-catalog-harness/tests/dice-target.ts',
    },
  ]);
  const after = scenarioCatalog([], [sevenWasRolled()]);
  expect(losses([after], retirements)).toEqual(['invariant dice.in-range']);
  expect(() =>
    readRetirements([{ ...retirements[0], reason: 'flaky' }])
  ).toThrow();
});

test('a proven invariant cannot silently become provisional', () => {
  const downgraded = catalog({
    invariants: FULL.invariants.map((claim) => ({
      ...claim,
      trust: 'provisional',
    })),
  });
  expect(losses([downgraded])).toEqual(['invariant dice.in-range is proven']);
  expect(
    coverageLosses([readEarlierCatalog(downgraded)], [EARLIER], [])
  ).toEqual([]);
});

test('keeping the name of a fault does not protect a lost failure mode', () => {
  const changed = catalog({
    actions: FULL.actions.map((action) =>
      action.fault === null
        ? action
        : { ...action, fault: { ...action.fault, fault: 'memory-loss' } }
    ),
  });
  expect(losses([changed])).toEqual([
    'target test/dice injects restart as process-restart at server (ordinary)',
  ]);
});
