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

export type RegressionShard = {
  readonly index: number;
  readonly total: number;
};

export function selectRegressionShard<T>(
  cases: readonly T[],
  shard?: RegressionShard
): readonly T[] {
  if (shard === undefined) return cases;
  if (
    !Number.isSafeInteger(shard.total) ||
    shard.total <= 0 ||
    !Number.isSafeInteger(shard.index) ||
    shard.index < 0 ||
    shard.index >= shard.total
  ) {
    throw new RangeError(
      `Invalid regression shard ${String(shard.index)}/${String(shard.total)}`
    );
  }
  const out: T[] = [];
  for (const [index, item] of cases.entries()) {
    if (index % shard.total === shard.index) out.push(item);
  }
  return out;
}

export function regressionSuite(
  targets: readonly ScenarioTarget[],
  home: string,
  shard?: RegressionShard
): void {
  const corpus = readRegressionCorpus(join(home, 'regressions'));
  const inProcess = activeRegressions(corpus).filter(
    ({ replay }) => replay.scenario.fidelity === 'in-process'
  );
  const selected = selectRegressionShard(inProcess, shard);

  if (shard === undefined || shard.index === 0) {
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
  }

  test.each(selected.map((known) => [known.id, known] as const))(
    '%s stays fixed',
    async (_id, known) => {
      const { status, detail } = await replayRegressionCase(
        known,
        targets,
        null
      );
      expect({ status, detail }).toEqual({
        status: 'holds',
        detail: known.summary,
      });
    }
  );
}
