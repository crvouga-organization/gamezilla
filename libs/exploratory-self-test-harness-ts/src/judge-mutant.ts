import { join } from 'node:path';
import { playReplays } from '@libs/scenario-player-harness-ts/play-replays';
import type { MutantResult } from './detection-report';
import { plantedDefect } from './detection-report';
import type { SearchedMutant } from './search-mutant';
import { fileNameOf } from './search-mutant';

type Verdict = Pick<MutantResult, 'outcome' | 'detail'>;

async function whyUnrelated(
  { mutant, detection }: SearchedMutant,
  folder: string
): Promise<string | null> {
  if (detection === null) return null;
  try {
    const [replayed] = await playReplays(
      [{ key: mutant.id, replay: detection.artifact, fidelity: null }],
      join(folder, 'without-the-edit', fileNameOf(mutant))
    );
    return replayed?.verdict === 'passes'
      ? null
      : `without the edit the recording ${replayed?.verdict ?? 'was not played'}: ${replayed?.detail ?? ''}`;
  } catch (error) {
    return `without the edit the recording could not be played: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function verdictOn(
  { detection, obstacle, finished, loaded, scenarios, doubts }: SearchedMutant,
  unrelated: string | null
): Verdict {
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

export async function judgeMutant(
  searched: SearchedMutant,
  folder: string
): Promise<MutantResult> {
  const { mutant, detection, scenarios, ms, explored } = searched;
  const unrelated = await whyUnrelated(searched, folder);
  return {
    ...plantedDefect(mutant),
    ...verdictOn(searched, unrelated),
    target: detection?.target ?? null,
    invariant: detection?.invariant ?? null,
    failure: detection?.failure ?? null,
    fingerprint: detection?.fingerprint ?? null,
    strategy: detection?.strategy ?? null,
    steps: detection?.steps ?? null,
    scenarios: detection?.scenarios ?? scenarios,
    ms: detection?.ms ?? ms,
    explored: { ...explored },
  };
}
