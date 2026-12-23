import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import { recordedCatalog } from './catalog-file';
import { readRegressionCorpus } from './regression-corpus-files';
import {
  activeRegressions,
  regressionCorpusProblems,
  replayRegressionCase,
} from './regression-replay';
import { catalogConflicts, scenarioCatalog } from './scenario-catalog';

export function regressionSuite(
  targets: readonly ScenarioTarget[],
  home: string
): void {
  const corpus = readRegressionCorpus(join(home, 'regressions'));

  test('the targets are complete and do not contradict each other', () => {
    expect([
      ...targets.flatMap(catalogProblems),
      ...catalogConflicts(
        targets.map((target) => scenarioCatalog([target], []))
      ),
    ]).toEqual([]);
  });

  test('catalog.json says what the targets cover, else `bun run --silent scenario record`', () => {
    expect(recordedCatalog(home)).toEqual(scenarioCatalog(targets, corpus));
  });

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
