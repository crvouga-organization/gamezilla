import type { MutantResult } from './detection-report';
import { plantedDefect } from './detection-report';
import type { SearchedMutant } from './search-mutant';

type Verdict = Pick<MutantResult, 'outcome' | 'detail'>;

function verdictOn({
  detection,
  unrelated,
  obstacle,
  finished,
  loaded,
  scenarios,
  doubts,
}: SearchedMutant): Verdict {
  if (detection !== null)
    return unrelated === null
      ? { outcome: 'found', detail: detection.message }
      : { outcome: 'unrelated', detail: unrelated };
  if (obstacle !== null)
    return { outcome: obstacle.outcome, detail: obstacle.why };
  if (!finished)
    return {
      outcome: 'unfinished',
      detail: [scenarios === 0 ? 'not played' : 'time ran out', ...doubts].join(
        '; '
      ),
    };
  return {
    outcome: loaded ? 'survived' : 'not reached',
    detail: doubts.join('; '),
  };
}

export function judgeMutant(searched: SearchedMutant): MutantResult {
  const { mutant, detection, scenarios, ms, explored } = searched;
  return {
    ...plantedDefect(mutant),
    ...verdictOn(searched),
    target: detection?.target ?? null,
    invariant: detection?.invariant ?? null,
    failure: detection?.failure ?? null,
    fingerprint: detection?.fingerprint ?? null,
    strategy: detection?.strategy ?? null,
    steps: detection?.steps ?? null,
    scenarios: detection?.scenarios ?? scenarios,
    ms: detection?.ms ?? ms,
    explored: { ...explored },
    uneditedFailures: [...searched.uneditedFailures],
  };
}
