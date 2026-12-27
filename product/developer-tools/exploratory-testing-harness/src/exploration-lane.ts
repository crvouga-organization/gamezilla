import type { Clock, Timers } from '@platform/clock-shared/types';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { confirm } from '@platform/exploratory-testing-shared/confirm';
import type { PlannedBatch } from '@platform/exploratory-testing-shared/exploratory-campaign';
import { runExploratoryCampaign } from '@platform/exploratory-testing-shared/exploratory-campaign';
import type {
  ExploratoryCampaignState,
  StoredCoverage,
  TargetTally,
} from '@platform/exploratory-testing-shared/exploratory-campaign-state';
import type { Provenance } from '@platform/exploratory-testing-shared/finding-artifact';
import { findingArtifact } from '@platform/exploratory-testing-shared/finding-artifact';
import type { ExplorationInput } from './exploration-input';
import type { ExplorationProfile } from './exploration-profiles';
import { EXPLORATION_PROFILES } from './exploration-profiles';
import type { LaneReport, TargetReport } from './exploration-report';
import { usableCorpus, usableRegressions } from './usable-corpus';

export type LaneAssignment = {
  readonly lane: string;
  readonly group: string;
  readonly targets: readonly ScenarioTarget[];
  readonly regressions?: readonly Scenario[];
  readonly candidates: readonly unknown[];
  readonly input: ExplorationInput;
  readonly runtime: string;
  readonly synthetic: boolean;
};

export type LaneSurroundings = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly stopRequested: () => boolean;
  readonly started: (batch: PlannedBatch) => void;
  readonly save: (report: LaneReport) => void;
};

const SAVE_EVERY_MS = 20_000;
const MINUTE_MS = 60_000;

function targetReport(tally: TargetTally): TargetReport {
  return {
    batches: tally.batches,
    scenarios: tally.scenarios,
    shrinkScenarios: tally.shrinkScenarios,
    applied: tally.applied,
    skipped: tally.skipped,
    idle: tally.idle,
    virtualMs: tally.virtualMs,
    elapsedMs: tally.elapsedMs,
    searchMs: tally.searchMs,
    faultSearch: { ...tally.faultSearch },
    schedules: tally.schedules,
    independentSchedules: tally.independentSchedules,
    determinismAudits: tally.determinismAudits,
    checks: { ...tally.checks },
    strategies: { ...tally.strategies },
    features: Object.fromEntries(tally.features),
  };
}

type Progress = {
  readonly assignment: LaneAssignment;
  readonly startedAt: number;
  readonly carried: ReadonlySet<string>;
  readonly rechecked: readonly unknown[];
};

function laneReport(
  { assignment, startedAt, carried, rechecked }: Progress,
  state: ExploratoryCampaignState | null,
  now: number,
  end: LaneReport['end']
): LaneReport {
  const { input, lane, group, runtime, synthetic } = assignment;
  const provenance: Provenance = {
    sha: input.sha,
    at: input.startedAt,
    campaign: `${input.campaign}/${lane}`,
    runtime,
    synthetic,
  };
  const problems: string[] = [];
  const findings = (state?.findings ?? []).flatMap((finding) => {
    try {
      return [findingArtifact(finding, provenance)];
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
      return [];
    }
  });
  return {
    lane,
    group,
    seed: `${input.campaign}/${lane}`,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(now).toISOString(),
    end,
    batches: state?.batches ?? 0,
    targets: Object.fromEntries(
      [...(state?.tallies ?? [])].map(([id, tally]) => [
        id,
        targetReport(tally),
      ])
    ),
    corpus: (state?.corpus ?? []).filter(({ id }) => !carried.has(id)),
    findings: [...rechecked, ...findings],
    recurrences: { ...state?.recurrences },
    problem: problems.length === 0 ? null : problems.join('; '),
  };
}

async function stillFailing(
  { targets, candidates, input }: LaneAssignment,
  limits: ExecutionLimits
): Promise<readonly unknown[]> {
  const failing: unknown[] = [];
  for (const candidate of candidates) {
    const { scenario, fingerprint } = readReplay(candidate);
    const target = targets.find(({ id }) => id === scenario.target);
    if (target === undefined || fingerprint === null) continue;
    if (input.known.includes(fingerprint)) continue;
    const { reproduced } = await confirm({
      target,
      scenario,
      fingerprint,
      attempts: 2,
      limits,
    });
    if (reproduced > 0) failing.push(candidate);
  }
  return failing;
}

function fingerprintsOf(artifacts: readonly unknown[]): readonly string[] {
  return artifacts.flatMap(
    (artifact) => readReplay(artifact).fingerprint ?? []
  );
}

function coverageOf({ coverage }: ExplorationInput): StoredCoverage {
  return new Map(
    Object.entries(coverage).map(([target, features]) => [
      target,
      new Map(Object.entries(features)),
    ])
  );
}

export async function exploreLane(
  assignment: LaneAssignment,
  surroundings: LaneSurroundings
): Promise<LaneReport> {
  const { input, targets, lane } = assignment;
  const { clock, stopRequested } = surroundings;
  const profile: ExplorationProfile = EXPLORATION_PROFILES[input.profile];
  const startedAt = clock.now();
  const deadlineMs = startedAt + input.minutes * MINUTE_MS;
  const limits = { timers: surroundings.timers, stallMs: profile.stallMs };
  const carried = usableCorpus(input.corpus, targets);
  const rechecked = await stillFailing(assignment, limits);
  const progress: Progress = {
    assignment,
    startedAt,
    carried: new Set(carried.map(({ id }) => id)),
    rechecked,
  };
  const saved = { at: startedAt };
  const state = await runExploratoryCampaign({
    targets,
    emphasis: new Map(Object.entries(input.emphasis)),
    strategies: profile.strategies,
    seed: `${input.campaign}/${lane}`,
    deadlineMs,
    batchMs: profile.batchMs,
    maxRuns: profile.maxRuns,
    maxBatches: Number.MAX_SAFE_INTEGER,
    maxShrinks: profile.maxShrinks,
    auditShare: profile.auditShare,
    schedulesPerBase: profile.schedulesPerBase,
    corpus: carried,
    regressions: usableRegressions(assignment.regressions ?? [], targets),
    coverage: coverageOf(input),
    known: new Set([...input.known, ...fingerprintsOf(rechecked)]),
    budget: {
      now: clock.now,
      stopRequested,
      limits,
      minimizeMs: profile.minimizeMs,
      maxReplays: profile.maxReplays,
      confirmations: profile.confirmations,
    },
    observe: (event, current) => {
      if (event.type === 'started') surroundings.started(event.batch);
      const now = clock.now();
      if (event.type !== 'finding' && now - saved.at < SAVE_EVERY_MS) return;
      saved.at = now;
      surroundings.save(laneReport(progress, current, now, 'running'));
    },
  });
  return laneReport(
    progress,
    state,
    clock.now(),
    stopRequested() ? 'stopped' : 'finished'
  );
}
