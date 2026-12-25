import { describe, expect, test } from 'bun:test';
import {
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';
import type { RegressionVerdict } from '@platform/regression-testing-harness/regression-replay';
import {
  activeRegressions,
  judgeRegression,
  regressionCorpusProblems,
  replayRegressionCase,
} from '@platform/regression-testing-harness/regression-replay';
import { selectRegressionShard } from '@platform/regression-testing-harness/regression-suite';
import type { TillBehaviour } from './till-fixture';
import { OVERDRAWN, tillTarget } from './till-fixture';

async function overdraft(): Promise<RegressionCase> {
  const { scenario, failure } = await replayScenario(
    tillTarget('overdraws'),
    OVERDRAWN,
    null
  );
  return regressionCase({
    id: 'till-owes-money',
    summary: 'Taking more than the till holds put it in debt.',
    invariant: failure?.invariant ?? null,
    issue: 12,
    failedAt: 'a'.repeat(40),
    minimumSteps: 1,
    replay: scenarioReplay(scenario, failure?.fingerprint ?? null),
  });
}

test('a case without the fingerprint of its failure is refused', async () => {
  const { schema, version, supersededBy, ...known } = await overdraft();
  expect(supersededBy).toBeNull();
  expect(`${schema} ${String(version)}`).toBe('regression-case 1');
  expect(() =>
    regressionCase({
      ...known,
      replay: scenarioReplay(known.replay.scenario, null),
    })
  ).toThrow('the replay names no fingerprint');
});

describe('a regression case tells a fix from a broken replay', () => {
  test.each<[TillBehaviour, RegressionVerdict['status']]>([
    ['sound', 'holds'],
    ['overdraws', 'returned'],
    ['explodes', 'broken-differently'],
    ['always-shut', 'drifted'],
    ['has-no-drawer', 'incompatible'],
  ])('on a till that is %s it %s', async (behaviour, status) => {
    const verdict = await replayRegressionCase(
      await overdraft(),
      [tillTarget(behaviour)],
      null
    );
    expect(verdict).toMatchObject({ id: 'till-owes-money', status });
  });

  test('a case whose target is gone is incompatible', async () => {
    expect(
      await replayRegressionCase(await overdraft(), [], null)
    ).toMatchObject({
      status: 'incompatible',
      detail: 'no target is named test/till',
    });
  });
});

test('a sound corpus has no problems', async () => {
  const targets = [tillTarget('sound')];
  expect(regressionCorpusProblems([await overdraft()], targets)).toEqual([]);
});

test('a case recorded where its target does not run any more is reported', async () => {
  const known = await overdraft();
  const { scenario } = known.replay;
  const replay = {
    ...known.replay,
    scenario: { ...scenario, fidelity: 'localhost' as const },
  };
  expect(
    regressionCorpusProblems([{ ...known, replay }], [tillTarget('sound')])
  ).toEqual([
    'till-owes-money was recorded localhost, where test/till does not run any more',
  ]);
});

test('duplicates, dead ends and unknown contracts are reported', async () => {
  const one = await overdraft();
  const corpus: readonly RegressionCase[] = [
    one,
    { ...one, id: 'same-again', invariant: 'till.renamed' },
    { ...one, id: 'replaced', supersededBy: 'nobody' },
  ];
  expect(activeRegressions(corpus).map(({ id }) => id)).toEqual([
    'till-owes-money',
    'same-again',
  ]);
  expect(regressionCorpusProblems(corpus, [tillTarget('sound')])).toEqual([
    'till-owes-money, same-again share one fingerprint',
    'till-owes-money, same-again share one scenario',
    'replaced is superseded by nobody, which does not exist',
    'same-again protects till.renamed, which no target declares',
  ]);
});

test('a run without the capability to check a regression cannot certify the fix', async () => {
  expect(
    judgeRegression(await overdraft(), {
      failure: null,
      commands: { applied: 1, skipped: 0, idle: 0 },
      unsupported: { 'till.never-negative': 'runtime lacks trace' },
    })
  ).toMatchObject({
    status: 'incompatible',
    detail: 'till.never-negative: runtime lacks trace',
  });
});

test('selectRegressionShard partitions cases evenly and rejects invalid shards', () => {
  const cases = Array.from({ length: 13 }, (_, index) => index);
  expect(selectRegressionShard(cases)).toEqual(cases);
  const parts = [0, 1, 2].map((index) =>
    selectRegressionShard(cases, { index, total: 3 })
  );
  expect(parts.map((part) => part.length)).toEqual([5, 4, 4]);
  expect(parts.flat().sort((a, b) => a - b)).toEqual(cases);
  expect(() => selectRegressionShard(cases, { index: 0, total: 0 })).toThrow(
    RangeError
  );
  expect(() => selectRegressionShard(cases, { index: -1, total: 3 })).toThrow(
    RangeError
  );
  expect(() => selectRegressionShard(cases, { index: 3, total: 3 })).toThrow(
    RangeError
  );
});
