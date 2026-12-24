import * as z from 'zod';
import {
  type JourneyOutcome,
  type Manifest,
  type StagedCapture,
  stagedCaptureSchema,
} from './exploration-manifest';
import { byId } from './ordering';

export const checkpointSchema = z.strictObject({
  id: z.string(),
  startedAt: z.string(),
  scope: z.string(),
  units: z.array(
    z.strictObject({
      id: z.string(),
      competitor: z.string(),
      journey: z.string(),
      status: z.enum(['waiting', 'done', 'failed', 'skipped']),
      attempts: z.number().int(),
      detail: z.string(),
      captures: z.array(stagedCaptureSchema),
    })
  ),
});

export type Checkpoint = z.infer<typeof checkpointSchema>;
export type Unit = Checkpoint['units'][number];

export type CampaignScope = {
  readonly competitor?: string | undefined;
  readonly game?: string | undefined;
  readonly feature?: string | undefined;
  readonly journey?: string | undefined;
};

export function planUnits(
  manifests: readonly Manifest[],
  scope: CampaignScope,
  include: (evidenceId: string) => boolean = () => true
): Unit[] {
  return manifests
    .filter(
      (manifest) =>
        scope.competitor === undefined ||
        manifest.competitor === scope.competitor
    )
    .flatMap((manifest) =>
      manifest.journeys
        .filter(
          (journey) =>
            (scope.journey === undefined || journey.id === scope.journey) &&
            (scope.game === undefined || journey.game === scope.game) &&
            (scope.feature === undefined ||
              journey.features.includes(scope.feature)) &&
            journey.steps.some(
              (step) =>
                step.do === 'capture' &&
                include(`${manifest.competitor}.${journey.id}.${step.id}`)
            )
        )
        .map((journey) => ({
          id: `${manifest.competitor}.${journey.id}`,
          competitor: manifest.competitor,
          journey: journey.id,
          status: 'waiting' as const,
          attempts: 0,
          detail: '',
          captures: [],
        }))
    )
    .sort(byId);
}

export type CampaignPorts = {
  readonly explore: (unit: Unit) => Promise<JourneyOutcome>;
  readonly checkpoint: (state: Checkpoint) => void;
  readonly report: (line: string) => void;
  readonly concurrency: number;
  readonly attempts: number;
};

async function attemptUnit(unit: Unit, ports: CampaignPorts): Promise<Unit> {
  let detail = '';
  for (let attempt = 1; attempt <= ports.attempts; attempt += 1) {
    const outcome = await ports.explore(unit).catch(
      (error: unknown): JourneyOutcome => ({
        status: 'failed',
        captures: [],
        detail: error instanceof Error ? error.message : String(error),
      })
    );
    const attempts = unit.attempts + attempt;
    if (outcome.status === 'done')
      return {
        ...unit,
        status: 'done',
        attempts,
        detail: '',
        captures: [...outcome.captures],
      };
    detail = outcome.detail;
    if (outcome.status === 'refused')
      return { ...unit, status: 'skipped', attempts, detail };
  }
  return {
    ...unit,
    status: 'failed',
    attempts: unit.attempts + ports.attempts,
    detail,
  };
}

export async function runCampaign(
  start: Checkpoint,
  ports: CampaignPorts
): Promise<Checkpoint> {
  const units = new Map(start.units.map((unit) => [unit.id, unit]));
  const snapshot = (): Checkpoint => ({ ...start, units: [...units.values()] });
  const lanes = new Map<string, Unit[]>();
  for (const unit of start.units) {
    if (unit.status === 'done' || unit.status === 'skipped') continue;
    const lane = lanes.get(unit.competitor) ?? [];
    lane.push(unit);
    lanes.set(unit.competitor, lane);
  }
  const queue = [...lanes.values()];
  const runLane = async (lane: readonly Unit[]): Promise<void> => {
    for (const unit of lane) {
      const finished = await attemptUnit(unit, ports);
      units.set(unit.id, finished);
      ports.checkpoint(snapshot());
      ports.report(
        `${finished.status} ${finished.id} (${String(finished.captures.length)} to accept)${finished.detail === '' ? '' : ` ${finished.detail}`}`
      );
    }
  };
  const waiting = queue.values();
  const runWorker = async (): Promise<void> => {
    for (const lane of waiting) await runLane(lane);
  };
  const workers = queue.slice(0, ports.concurrency).map(runWorker);
  await Promise.all(workers);
  return snapshot();
}

export function capturesOf(
  checkpoint: Checkpoint,
  competitor: string
): StagedCapture[] {
  return checkpoint.units
    .filter((unit) => unit.competitor === competitor && unit.status === 'done')
    .flatMap((unit) => unit.captures);
}
