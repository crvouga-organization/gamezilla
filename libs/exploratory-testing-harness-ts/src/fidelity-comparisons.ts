import type { Replayed } from '@libs/scenario-player-harness-ts/replay-request';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { ScenarioResult } from '@pkgs/deterministic-scenario-shared-ts/fidelity-gaps';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { FIDELITIES } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { FINDING_KINDS } from '@pkgs/exploratory-testing-shared-ts/classify';
import { COMPARISON_VERDICTS } from '@pkgs/exploratory-testing-shared-ts/compare-fidelities';
import * as z from 'zod';
import { COMMIT, INSTANT } from './exploration-report';

export const COMPARISON_SCHEMA = 'gamezilla.fidelity-comparison';
export const COMPARISON_VERSION = 1;
export const COMPARED_AT: Fidelity = 'localhost';

const COUNT = z.int().min(0);
const MINUTE_MS = 60_000;

export const PLANNED_COMPARISON = z.object({
  key: z.string(),
  source: z.enum(['finding', 'regression case', 'corpus']),
  target: z.string(),
  replay: z.unknown(),
});
export type PlannedComparison = z.infer<typeof PLANNED_COMPARISON>;

const RESULT = z.object({
  verdict: z.enum(COMPARISON_VERDICTS),
  reason: z.string(),
  attempts: COUNT,
  reproduced: COUNT,
  judgement: z
    .object({ finding: z.enum(FINDING_KINDS), reasons: z.array(z.string()) })
    .nullable(),
  finding: z.unknown(),
});
export type ComparisonResult = z.infer<typeof RESULT>;

const COMPARISON = RESULT.extend({
  ...PLANNED_COMPARISON.omit({ replay: true }).shape,
  fingerprint: z.string().nullable(),
  elapsedMs: COUNT,
});
export type Comparison = z.infer<typeof COMPARISON>;

const REPORT = z.object({
  schema: z.literal(COMPARISON_SCHEMA),
  version: z.literal(COMPARISON_VERSION),
  sha: COMMIT,
  fidelity: z.enum(FIDELITIES),
  startedAt: INSTANT,
  endedAt: INSTANT,
  comparisons: z.array(COMPARISON),
  left: COUNT,
});
export type ComparisonReport = z.infer<typeof REPORT>;

export function readComparisonResult(value: unknown): ComparisonResult {
  return RESULT.parse(value);
}

export function readComparisonReport(value: unknown): ComparisonReport {
  return REPORT.parse(value);
}

export type ComparisonSurroundings = {
  readonly clock: Clock;
  readonly stopRequested: () => boolean;
  readonly simulate: (
    planned: readonly PlannedComparison[]
  ) => Promise<readonly Replayed[]>;
  readonly compare: (
    key: string,
    simulated: ScenarioResult
  ) => Promise<ComparisonResult>;
  readonly save: (soFar: ComparisonReport) => void;
};

function unplayed({ verdict, detail }: Replayed): ComparisonResult {
  return {
    verdict: verdict === 'unsupported' ? 'unsupported' : 'inconclusive',
    reason: detail,
    attempts: 0,
    reproduced: 0,
    judgement: null,
    finding: null,
  };
}

export type ComparisonPlan = {
  readonly sha: string;
  readonly minutes: number;
  readonly planned: readonly PlannedComparison[];
};

async function compareOne(
  { key, source, target }: PlannedComparison,
  replayed: Replayed | undefined,
  { clock, compare }: ComparisonSurroundings
): Promise<Comparison> {
  if (replayed === undefined)
    throw new Error(`${key} was not played in the simulation`);
  const { outcome } = replayed;
  const from = clock.now();
  const result =
    outcome === null ? unplayed(replayed) : await compare(key, outcome);
  return {
    ...result,
    key,
    source,
    target,
    fingerprint: outcome?.failure?.fingerprint ?? null,
    elapsedMs: Math.round(clock.now() - from),
  };
}

export async function compareScenarios(
  { sha, minutes, planned }: ComparisonPlan,
  surroundings: ComparisonSurroundings
): Promise<ComparisonReport> {
  const { clock, stopRequested, simulate, save } = surroundings;
  const startedAt = clock.now();
  const deadline = startedAt + minutes * MINUTE_MS;
  const comparisons: Comparison[] = [];
  const report = (): ComparisonReport => ({
    schema: COMPARISON_SCHEMA,
    version: COMPARISON_VERSION,
    sha,
    fidelity: COMPARED_AT,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(clock.now()).toISOString(),
    comparisons: comparisons.slice(),
    left: planned.length - comparisons.length,
  });
  const played = new Map(
    (await simulate(planned)).map((replayed) => [replayed.key, replayed])
  );
  for (const next of planned) {
    if (stopRequested() || clock.now() >= deadline) break;
    comparisons.push(
      await compareOne(next, played.get(next.key), surroundings)
    );
    save(report());
  }
  return report();
}

const MEANING: Readonly<Record<Comparison['verdict'], string>> = {
  agrees: 'behave alike',
  reproduced: 'fail in both',
  differs: 'behave differently',
  unsupported: 'cannot run there',
  inconclusive: 'say nothing',
};

export function verdictCounts(
  comparisons: readonly Pick<Comparison, 'verdict'>[]
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const { verdict } of comparisons)
    counts[verdict] = (counts[verdict] ?? 0) + 1;
  return counts;
}

export function comparisonLine(
  counts: Readonly<Record<string, number>>
): string {
  const parts = COMPARISON_VERDICTS.flatMap((verdict) => {
    const amount = counts[verdict] ?? 0;
    return amount === 0 ? [] : [`${String(amount)} ${MEANING[verdict]}`];
  });
  return `- Simulation against the ${COMPARED_AT} stack: ${parts.length === 0 ? 'nothing compared' : parts.join(', ')}`;
}

export function comparisonSummary({
  comparisons,
  left,
}: ComparisonReport): string {
  return [
    '### Exploratory Testing, simulation against a real stack',
    '',
    comparisonLine(verdictCounts(comparisons)),
    ...(left === 0
      ? []
      : [
          `- ${String(left)} more did not fit into the time and wait for later`,
        ]),
    ...comparisons.map(
      ({ key, target, verdict, reason, elapsedMs }) =>
        `- ${verdict}: ${key} on \`${target}\` (${String(Math.round(elapsedMs / 1_000))} s): ${reason.replaceAll('\n', ' ').slice(0, 400)}`
    ),
    '',
  ].join('\n');
}
