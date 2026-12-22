import { expect, test } from 'bun:test';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { readRegressionCorpus } from './regression-corpus-files';
import {
  activeRegressions,
  regressionCorpusProblems,
  replayRegressionCase,
} from './regression-replay';

export function regressionSuite(
  targets: readonly ScenarioTarget[],
  corpusDir: string
): void {
  const corpus = readRegressionCorpus(corpusDir);

  test('the regression corpus is consistent', () => {
    expect(regressionCorpusProblems(corpus, targets)).toEqual([]);
  });

  test.each(
    activeRegressions(corpus)
      .filter(({ replay }) => replay.scenario.fidelity === 'in-process')
      .map((known) => [known.id, known] as const)
  )('%s stays fixed', async (_id, known) => {
    const { status, detail } = await replayRegressionCase(known, targets, null);
    expect({ status, detail }).toEqual({
      status: 'holds',
      detail: known.summary,
    });
  });
}
