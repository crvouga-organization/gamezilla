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

type Unanswered = {
  readonly id: string;
  readonly status: 'unsupported' | 'inconclusive';
  readonly detail: string;
};

export type CorpusVerdict = (RegressionVerdict | Unanswered) & {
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
  { verdict: played, outcome, detail }: Omit<Replayed, 'key' | 'text'>
): CorpusVerdict {
  const { id, issue, replay } = regression;
  const known = { issue, fingerprint: replay.fingerprint ?? '' };
  if (played === 'unsupported' || played === 'inconclusive')
    return { ...known, id, status: played, detail };
  return outcome === null
    ? { ...known, id, status: 'incompatible', detail }
    : { ...known, ...judgeRegression(regression, outcome) };
}

export function isAnswered({ status }: CorpusVerdict): boolean {
  return status !== 'unsupported' && status !== 'inconclusive';
}

export function hasReturned(verdict: CorpusVerdict): boolean {
  return isAnswered(verdict) && verdict.status !== 'holds';
}

export async function replayCorpus(
  corpus: readonly RegressionCase[],
  fidelity: Fidelity
): Promise<readonly CorpusVerdict[]> {
  const played = await playEach(
    corpus.map((regression) => ({
      key: regression.id,
      replay: regression.replay,
      fidelity,
      subject: regression,
    }))
  );
  return played.map(({ subject, replayed }) => verdictOn(subject, replayed));
}
