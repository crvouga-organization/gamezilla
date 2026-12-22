import { regressionsHome } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { Replayed } from '@libs/scenario-player-harness-ts/replay-request';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import type { RegressionCase } from '@pkgs/regression-testing-harness-ts/regression-case';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import type { RegressionVerdict } from '@pkgs/regression-testing-harness-ts/regression-replay';
import {
  activeRegressions,
  judgeRegression,
} from '@pkgs/regression-testing-harness-ts/regression-replay';
import { playEach } from './play-each';

export type CorpusVerdict = RegressionVerdict & {
  readonly fingerprint: string;
  readonly issue: number | null;
};

export function regressionCorpus(): readonly RegressionCase[] {
  return SCENARIO_GROUPS.flatMap((group) =>
    activeRegressions(readRegressionCorpus(regressionsHome(group)))
  );
}

export function verdictOn(
  regression: RegressionCase,
  { outcome, detail }: Pick<Replayed, 'outcome' | 'detail'>
): CorpusVerdict {
  const { id, issue, replay } = regression;
  const verdict: RegressionVerdict =
    outcome === null
      ? { id, status: 'incompatible', detail }
      : judgeRegression(regression, outcome);
  return { ...verdict, issue, fingerprint: replay.fingerprint ?? '' };
}

export async function replayCorpus(
  corpus: readonly RegressionCase[],
  fidelity: Fidelity | null
): Promise<readonly CorpusVerdict[]> {
  const played = await playEach(
    corpus.map((regression) => ({
      key: regression.id,
      replay: regression.replay,
      fidelity,
      subject: regression,
    }))
  );
  return played.flatMap(({ subject, replayed }) =>
    fidelity !== null && replayed.verdict === 'unsupported'
      ? []
      : [verdictOn(subject, replayed)]
  );
}
