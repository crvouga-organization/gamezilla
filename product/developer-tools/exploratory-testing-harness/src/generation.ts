import * as z from 'zod';
import type { LaneReport, ShardReport } from './exploration-report';
import { AMOUNTS, COMMIT, INSTANT } from './exploration-report';

const AMOUNT = z.number().min(0);

const VOLUME = z.object({
  runnerMs: AMOUNT,
  laneMs: AMOUNT,
  scenarioMs: AMOUNT,
  batches: AMOUNT,
  scenarios: AMOUNT,
  shrinkScenarios: AMOUNT,
  commands: AMOUNT,
  skipped: AMOUNT,
  idle: AMOUNT,
  virtualMs: AMOUNT,
  schedules: AMOUNT,
  independentSchedules: AMOUNT,
  determinismAudits: AMOUNT,
  invariantChecks: AMOUNT,
  novel: AMOUNT,
  discovered: AMOUNT,
  recurrences: AMOUNT,
});

export const GENERATION = z.object({
  generation: z.int().min(1),
  campaign: z.string(),
  profile: z.string(),
  sha: COMMIT,
  startedAt: INSTANT,
  endedAt: INSTANT,
  url: z.string().nullable(),
  lanes: AMOUNTS,
  runners: AMOUNT,
  lostRunners: AMOUNT,
  yielded: AMOUNT,
  volume: VOLUME,
  coverage: AMOUNTS,
  comparisons: AMOUNTS,
  problems: z.array(z.string()),
});

export const PERIOD = z.object({
  period: z.string(),
  generations: AMOUNT,
  volume: VOLUME,
});

export type Volume = z.infer<typeof VOLUME>;
export type Generation = z.infer<typeof GENERATION>;
export type Period = z.infer<typeof PERIOD>;

export const NO_VOLUME: Volume = {
  runnerMs: 0,
  laneMs: 0,
  scenarioMs: 0,
  batches: 0,
  scenarios: 0,
  shrinkScenarios: 0,
  commands: 0,
  skipped: 0,
  idle: 0,
  virtualMs: 0,
  schedules: 0,
  independentSchedules: 0,
  determinismAudits: 0,
  invariantChecks: 0,
  novel: 0,
  discovered: 0,
  recurrences: 0,
};

export function addVolumes(left: Volume, right: Volume): Volume {
  return {
    runnerMs: left.runnerMs + right.runnerMs,
    laneMs: left.laneMs + right.laneMs,
    scenarioMs: left.scenarioMs + right.scenarioMs,
    batches: left.batches + right.batches,
    scenarios: left.scenarios + right.scenarios,
    shrinkScenarios: left.shrinkScenarios + right.shrinkScenarios,
    commands: left.commands + right.commands,
    skipped: left.skipped + right.skipped,
    idle: left.idle + right.idle,
    virtualMs: left.virtualMs + right.virtualMs,
    schedules: left.schedules + right.schedules,
    independentSchedules:
      left.independentSchedules + right.independentSchedules,
    determinismAudits: left.determinismAudits + right.determinismAudits,
    invariantChecks: left.invariantChecks + right.invariantChecks,
    novel: left.novel + right.novel,
    discovered: left.discovered + right.discovered,
    recurrences: left.recurrences + right.recurrences,
  };
}

function sum(amounts: Readonly<Record<string, number>>): number {
  return Object.values(amounts).reduce((total, amount) => total + amount, 0);
}

function timeOf({
  startedAt,
  endedAt,
}: Pick<LaneReport, 'startedAt' | 'endedAt'>): number {
  return Date.parse(endedAt) - Date.parse(startedAt);
}

function laneVolume(lane: LaneReport): Volume {
  const targets = Object.values(lane.targets).map((target) => ({
    ...NO_VOLUME,
    scenarioMs: target.elapsedMs + (target.searchMs ?? 0),
    batches: target.batches,
    scenarios: target.scenarios,
    shrinkScenarios: target.shrinkScenarios,
    commands: target.applied,
    skipped: target.skipped,
    idle: target.idle,
    virtualMs: target.virtualMs,
    schedules: target.schedules,
    independentSchedules: target.independentSchedules,
    determinismAudits: target.determinismAudits,
    invariantChecks: sum(target.checks),
  }));
  return targets.reduce(addVolumes, {
    ...NO_VOLUME,
    laneMs: timeOf(lane),
    discovered: lane.findings.length,
    recurrences: sum(lane.recurrences),
  });
}

export const COVERAGE_KINDS = {
  act: 'commands',
  pair: 'command pairs',
  state: 'states',
  edge: 'transitions',
  fault: 'fault kinds',
  inject: 'fault injection points',
  recover: 'recovery paths',
  race: 'scheduling patterns',
  wire: 'delivery patterns',
  inv: 'invariants exercised',
} as const;

export function coverageCounts(
  features: Iterable<string>
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const feature of features) {
    const kind = feature.split(':', 1)[0] ?? feature;
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

export type GenerationRun = {
  readonly campaign: string;
  readonly profile: string;
  readonly sha: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly url: string | null;
  readonly lostRunners: number;
  readonly comparisons: Readonly<Record<string, number>>;
};

export function summarizeGeneration(args: {
  readonly generation: number;
  readonly run: GenerationRun;
  readonly shards: readonly ShardReport[];
  readonly novel: number;
}): Generation {
  const lanes = args.shards.flatMap((shard) => shard.lanes);
  const features = lanes.flatMap((lane) =>
    Object.entries(lane.targets).flatMap(([target, report]) =>
      Object.keys(report.features).map((feature) => ({ target, feature }))
    )
  );
  const unique = new Map(
    features.map(({ target, feature }) => [`${target} ${feature}`, feature])
  );
  const ends: Record<string, number> = {};
  for (const { end } of lanes) ends[end] = (ends[end] ?? 0) + 1;
  return {
    generation: args.generation,
    ...args.run,
    comparisons: { ...args.run.comparisons },
    lanes: ends,
    runners: args.shards.length,
    yielded: args.shards.filter(({ yielded }) => yielded).length,
    volume: {
      ...lanes.map(laneVolume).reduce(addVolumes, NO_VOLUME),
      runnerMs: args.shards.reduce((sum, shard) => sum + timeOf(shard), 0),
      novel: args.novel,
    },
    coverage: coverageCounts(unique.values()),
    problems: [
      ...(args.run.lostRunners === 0
        ? []
        : [`no report from ${String(args.run.lostRunners)} of the runners`]),
      ...lanes.flatMap(({ lane, problem }) =>
        problem === null ? [] : [`${lane}: ${problem}`]
      ),
    ],
  };
}
