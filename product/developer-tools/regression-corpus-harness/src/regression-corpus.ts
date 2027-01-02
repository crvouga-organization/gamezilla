import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import type { RegressionVerdict } from '@platform/regression-testing-harness/regression-replay';
import {
  activeRegressions,
  judgeRegression,
} from '@platform/regression-testing-harness/regression-replay';
import { regressionsHome } from '@product/scenario-catalog-harness/catalog-files';
import { SCENARIO_GROUPS } from '@product/scenario-catalog-harness/scenario-groups';
import type { Replayed } from '@product/scenario-player-harness/replay-request';
import type { Played } from './play-each';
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

export function playCorpus(
  corpus: readonly RegressionCase[],
  fidelity: Fidelity
): Promise<readonly Played<RegressionCase>[]> {
  return playEach(
    corpus.map((regression) => ({
      key: regression.id,
      replay: regression.replay,
      fidelity,
      invariant: regression.invariant,
      subject: regression,
    }))
  );
}

export function verdictsOn(
  played: readonly Played<RegressionCase>[]
): readonly CorpusVerdict[] {
  return played.map(({ subject, replayed }) => verdictOn(subject, replayed));
}

export async function replayCorpus(
  corpus: readonly RegressionCase[],
  fidelity: Fidelity
): Promise<readonly CorpusVerdict[]> {
  return verdictsOn(await playCorpus(corpus, fidelity));
}
