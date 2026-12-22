import { describe, expect, test } from 'bun:test';
import {
  replayScenario,
  scenarioReplay,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { RegressionCase } from '@pkgs/regression-testing-harness-ts/regression-case';
import type { RegressionVerdict } from '@pkgs/regression-testing-harness-ts/regression-replay';
import {
  activeRegressions,
  regressionCorpusProblems,
  replayRegressionCase,
} from '@pkgs/regression-testing-harness-ts/regression-replay';
import type { TillBehaviour } from './till-fixture';
import { OVERDRAWN, tillTarget } from './till-fixture';

async function overdraft(): Promise<RegressionCase> {
  const { failure } = await replayScenario(
    tillTarget('overdraws'),
    OVERDRAWN,
    null
  );
  return {
    schema: 'gamezilla.regression-case',
    version: 1,
    id: 'till-owes-money',
    summary: 'Taking more than the till holds put it in debt.',
    invariant: 'till.never-negative',
    issue: 12,
    failedAt: 'a'.repeat(40),
    performedSteps: 2,
    supersededBy: null,
    replay: scenarioReplay(OVERDRAWN, failure?.fingerprint ?? 'missing'),
  };
}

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
