import { describe, expect, test } from 'bun:test';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { Retirement } from '../src/coverage-ratchet';
import { coverageLosses, readRetirements } from '../src/coverage-ratchet';
import type { GroupCatalog } from '../src/group-catalog';
import { groupCatalog, readGroupCatalog } from '../src/group-catalog';
import { diceTarget } from './dice-target';

const RESTART = {
  fault: 'process-restart',
  boundary: 'server',
  level: 'ordinary',
  contract: 'A server can restart at any time.',
} as const;

const FULL: ScenarioTarget = {
  ...diceTarget(6),
  actions: [
    { name: 'roll', fault: null, overlaps: false },
    { name: 'restart', fault: RESTART, overlaps: false },
  ],
};

function catalog(
  changes: Partial<ScenarioTarget> = {},
  regressions: readonly string[] = ['seven-was-rolled']
): GroupCatalog {
  return groupCatalog('test', [{ ...FULL, ...changes }], regressions);
}

function losses(
  after: readonly GroupCatalog[],
  retirements: readonly Retirement[] = []
): readonly string[] {
  return coverageLosses([catalog()], after, retirements);
}

test('a catalog survives being written and read', () => {
  const written = catalog();
  expect(readGroupCatalog(JSON.parse(JSON.stringify(written)))).toEqual(
    written
  );
  expect(written.faults).toEqual([{ action: 'restart', ...RESTART }]);
});

describe('coverage cannot shrink unnoticed', () => {
  test('adding coverage is no loss', () => {
    expect(losses([catalog(), groupCatalog('new', [], ['another'])])).toEqual(
      []
    );
  });

  test.each<[string, GroupCatalog, readonly string[]]>([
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
  ])('losing %s is reported', (_what, after, expected) => {
    expect(losses([after])).toEqual([...expected]);
  });

  test('losing a target is one loss, however much it covered', () => {
    expect(losses([groupCatalog('test', [], ['seven-was-rolled'])])).toEqual([
      'target test/dice',
      'invariant dice.in-range',
    ]);
  });
});

test('a retirement with a reason and evidence is accepted', () => {
  const retirements = readRetirements([
    {
      retired: 'target test/dice',
      reason: 'The die was replaced by a deck, which has its own target.',
      evidence: 'libs/scenario-catalog-harness-ts/tests/dice-target.ts',
    },
  ]);
  const after = groupCatalog('test', [], ['seven-was-rolled']);
  expect(losses([after], retirements)).toEqual(['invariant dice.in-range']);
  expect(() =>
    readRetirements([{ ...retirements[0], reason: 'flaky' }])
  ).toThrow();
});
