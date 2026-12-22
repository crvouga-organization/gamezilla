import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { ProcessSurroundings } from './detection-process';
import type {
  DetectionReport,
  LeftOut,
  MutantResult,
} from './detection-report';
import { detectionReport, plantedDefect, unfinished } from './detection-report';
import type { Detection } from './detection-request';
import { judgeMutant } from './judge-mutant';
import type { PlacedMutant, SearchBounds } from './search-mutant';
import { searchMutant } from './search-mutant';

export type DetectionPlan = SearchBounds & {
  readonly placed: readonly PlacedMutant[];
  readonly lanes: number;
};

export type DetectionSurroundings = ProcessSurroundings & {
  readonly print: (text: string) => void;
  readonly save: (report: DetectionReport) => void;
};

export type SyntheticFinding = Pick<Detection, 'fingerprint' | 'artifact'>;

export type MeasuredDetection = {
  readonly report: DetectionReport;
  readonly findings: readonly SyntheticFinding[];
};

type Measured = {
  readonly result: MutantResult;
  readonly detection: Detection | null;
};

export const MAX_LANES = 16;
const SECOND_MS = 1_000;
const MESSAGE_SHOWN = 160;

function firstWords(result: MutantResult): string {
  const { id, outcome, invariant, failure, target, detail } = result;
  const effort = `${String(result.scenarios)} scenarios in ${(result.ms / SECOND_MS).toFixed(1)} s`;
  if (outcome === 'found')
    return `${id}: ${invariant ?? failure ?? outcome} on ${target ?? 'a target'} after ${effort}`;
  const why = detail === '' ? '' : `, ${detail.slice(0, MESSAGE_SHOWN)}`;
  return `${id}: ${outcome} after ${effort}${why}`;
}

async function measureMutant(
  next: PlacedMutant,
  plan: DetectionPlan,
  surroundings: DetectionSurroundings
): Promise<Measured> {
  const searched = await searchMutant(next, plan, surroundings);
  const result = await judgeMutant(searched, plan.folder);
  return { result, detection: searched.detection };
}

async function measureAll(
  plan: DetectionPlan,
  surroundings: DetectionSurroundings,
  measured: Map<string, Measured>,
  save: () => void
): Promise<void> {
  const { placed, lanes } = plan;
  assert.inRange(lanes, 1, MAX_LANES, 'a detection run needs 1 to 16 lanes');
  const queue = placed.values();
  const lane = async (): Promise<void> => {
    for (const next of queue) {
      if (surroundings.stopRequested()) return;
      const one = await measureMutant(next, plan, surroundings);
      measured.set(next.mutant.id, one);
      save();
      surroundings.print(
        `${String(measured.size)}/${String(placed.length)} ${firstWords(one.result)}`
      );
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
}

export async function measureDetection(
  plan: DetectionPlan,
  left: LeftOut,
  surroundings: DetectionSurroundings
): Promise<MeasuredDetection> {
  const { placed, sha, effort } = plan;
  const at = (): string => new Date(surroundings.clock.now()).toISOString();
  const startedAt = at();
  const measured = new Map<string, Measured>();
  const reportNow = (): DetectionReport =>
    detectionReport(
      { sha, ...effort, startedAt, endedAt: at() },
      placed.map(
        ({ mutant }) =>
          measured.get(mutant.id)?.result ??
          unfinished(plantedDefect(mutant), 'not played')
      ),
      left
    );
  const save = (): void => surroundings.save(reportNow());
  save();
  await measureAll(plan, surroundings, measured, save);
  return {
    report: reportNow(),
    findings: [...measured.values()].flatMap(({ result, detection }) =>
      detection !== null && result.outcome === 'found' ? [detection] : []
    ),
  };
}
