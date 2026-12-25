import type { Clock, Timers } from '@platform/clock-shared/types';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { ExploratoryCampaignEvent } from '@platform/exploratory-testing-shared/exploratory-campaign';
import { runExploratoryCampaign } from '@platform/exploratory-testing-shared/exploratory-campaign';
import type { ExploratoryFinding } from '@platform/exploratory-testing-shared/exploratory-finding';
import { findingArtifact } from '@platform/exploratory-testing-shared/finding-artifact';
import { EXPLORATION_STRATEGIES } from '@platform/exploratory-testing-shared/strategies';
import type { Detection, DetectionBudget, Explored } from './detection-request';

export type EditedExploration = {
  readonly targets: readonly ScenarioTarget[];
  readonly budget: DetectionBudget;
  readonly known: readonly string[];
  readonly loaded: () => boolean;
  readonly sha: string;
  readonly at: string;
  readonly source: string;
  readonly runtime: string;
};

export type ExplorationSurroundings = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly playing: (target: string) => void;
};

const SECOND_MS = 1_000;
const SCENARIOS_PER_BATCH = 20;
const STALL_MS = 20_000;
const MINIMIZE_MS = 10_000;
const MINIMIZING_REPLAYS = 300;
const MESSAGE_LIMIT = 300;

type Sighting = Pick<Detection, 'scenarios' | 'ms'>;

type Watch = {
  readonly startedAt: number;
  readonly deadlineMs: number;
  readonly sightings: Map<string, Sighting>;
  readonly explored: Record<string, number>;
  readonly doubts: string[];
  scenarios: number;
  finding: ExploratoryFinding | null;
};

function watched(
  target: ScenarioTarget,
  watch: Watch,
  { clock, playing }: ExplorationSurroundings
): ScenarioTarget {
  return {
    ...target,
    play: async (...args) => {
      playing(target.id);
      const outcome = await target.play(...args);
      watch.scenarios += 1;
      watch.explored[target.id] = (watch.explored[target.id] ?? 0) + 1;
      const fingerprint = outcome.failure?.fingerprint;
      if (fingerprint !== undefined && !watch.sightings.has(fingerprint))
        watch.sightings.set(fingerprint, {
          scenarios: watch.scenarios,
          ms: clock.now() - watch.startedAt,
        });
      return outcome;
    },
  };
}

function isCertain({ failure, confirmation }: ExploratoryFinding): boolean {
  return (
    failure.kind !== 'nondeterminism' &&
    confirmation.reproduced === confirmation.attempts
  );
}

function consider(watch: Watch, event: ExploratoryCampaignEvent): void {
  if (event.type !== 'finding' || watch.finding !== null) return;
  const { finding } = event;
  if (isCertain(finding)) {
    watch.finding = finding;
    return;
  }
  const { target, failure, classification } = finding;
  watch.doubts.push(
    `${target.id}: ${classification.finding}, ${failure.invariant ?? failure.kind}: ${failure.message.slice(0, MESSAGE_LIMIT)}`
  );
}

function detectionOf(
  finding: ExploratoryFinding,
  watch: Watch,
  { sha, at, source, runtime }: EditedExploration
): Detection {
  const { target, failure, discovery, minimized } = finding;
  const sighting = watch.sightings.get(failure.fingerprint);
  if (sighting === undefined)
    throw new Error(`${target.id}: a finding that no scenario showed`);
  return {
    target: target.id,
    invariant: failure.invariant,
    failure: failure.kind,
    fingerprint: failure.fingerprint,
    message: failure.message.slice(0, MESSAGE_LIMIT),
    strategy: discovery.strategy,
    steps: minimized.scenario.steps.length,
    ...sighting,
    artifact: findingArtifact(finding, {
      sha,
      at,
      campaign: `self-test/${source}`,
      runtime,
      synthetic: true,
    }),
  };
}

async function explore(
  { targets, budget, known, loaded }: EditedExploration,
  surroundings: ExplorationSurroundings,
  watch: Watch
): Promise<void> {
  const { clock, timers } = surroundings;
  const batches = { ended: 0 };
  await runExploratoryCampaign({
    targets: targets.map((target) => watched(target, watch, surroundings)),
    emphasis: new Map(),
    strategies: EXPLORATION_STRATEGIES,
    seed: budget.seed,
    deadlineMs: watch.deadlineMs,
    batchMs: Number.POSITIVE_INFINITY,
    maxRuns: SCENARIOS_PER_BATCH,
    maxBatches: Math.ceil(budget.scenarios / SCENARIOS_PER_BATCH),
    maxShrinks: MINIMIZING_REPLAYS,
    auditShare: 0,
    schedulesPerBase: SCENARIOS_PER_BATCH,
    corpus: [],
    coverage: new Map(),
    known: new Set(known),
    budget: {
      now: clock.now,
      stopRequested: () =>
        watch.finding !== null || (!loaded() && batches.ended > targets.length),
      limits: { timers, stallMs: STALL_MS },
      minimizeMs: MINIMIZE_MS,
      maxReplays: MINIMIZING_REPLAYS,
      confirmations: 2,
    },
    observe: (event) => {
      if (event.type === 'batch') batches.ended += 1;
      consider(watch, event);
    },
  });
}

export async function exploreEdited(
  request: EditedExploration,
  surroundings: ExplorationSurroundings
): Promise<Explored> {
  const { budget, loaded } = request;
  const { clock } = surroundings;
  const startedAt = clock.now();
  const watch: Watch = {
    startedAt,
    deadlineMs: startedAt + budget.seconds * SECOND_MS,
    sightings: new Map(),
    explored: {},
    doubts: [],
    scenarios: 0,
    finding: null,
  };
  await explore(request, surroundings, watch);
  return {
    finished: watch.finding !== null || clock.now() < watch.deadlineMs,
    loaded: loaded(),
    scenarios: watch.scenarios,
    ms: clock.now() - watch.startedAt,
    explored: watch.explored,
    detection:
      watch.finding === null
        ? null
        : detectionOf(watch.finding, watch, request),
    doubts: watch.doubts,
  };
}
