import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { ExploratoryCampaignEvent } from './exploratory-campaign';
import { runExploratoryCampaign } from './exploratory-campaign';
import type { ExploratoryFinding } from './exploratory-finding';
import { EXPLORATION_STRATEGIES } from './strategies';

export type DefectSearch = {
  readonly seed: string;
  readonly batches: number;
  readonly scenariosPerBatch: number;
  readonly minimizingReplays: number;
};

export type Detection = {
  readonly finding: ExploratoryFinding;
  readonly scenarios: number;
};

export const DEFECT_SEARCH: DefectSearch = {
  seed: 'known-defect',
  batches: 40,
  scenariosPerBatch: 20,
  minimizingReplays: 100,
};

const FOUND = 1;
const EVIDENCE = 160;

export function brokenBy({ failure }: ExploratoryFinding): string {
  return failure.invariant ?? failure.kind;
}

export async function findDefect(
  target: ScenarioTarget,
  breaks: string,
  search: DefectSearch = DEFECT_SEARCH
): Promise<Detection> {
  const { seed, batches, scenariosPerBatch, minimizingReplays } = search;
  const others = new Set<string>();
  const matches: ExploratoryFinding[] = [];
  let scenarios = 0;
  const observe = (event: ExploratoryCampaignEvent): void => {
    if (event.type === 'batch') scenarios += event.report.scenarios;
    if (event.type !== 'finding') return;
    const { finding } = event;
    if (brokenBy(finding) === breaks) matches.push(finding);
    else
      others.add(
        `${brokenBy(finding)}: ${finding.failure.message.slice(0, EVIDENCE)}`
      );
  };
  await runExploratoryCampaign({
    targets: [target],
    emphasis: new Map(),
    strategies: EXPLORATION_STRATEGIES,
    seed,
    deadlineMs: FOUND,
    batchMs: Number.POSITIVE_INFINITY,
    maxRuns: scenariosPerBatch,
    maxBatches: batches,
    maxShrinks: minimizingReplays,
    auditShare: 0,
    corpus: [],
    known: new Set(),
    coverage: new Map(),
    schedulesPerBase: 10,
    budget: {
      now: () => (matches.length > 0 ? FOUND : 0),
      limits: null,
      minimizeMs: Number.POSITIVE_INFINITY,
      maxReplays: minimizingReplays,
      confirmations: 2,
    },
    observe,
  });
  const [finding] = matches;
  if (finding === undefined)
    throw new Error(
      `${target.id}: ${breaks} was not found in ${String(scenarios)} scenarios, only ${[...others].join('; ') || 'nothing'}`
    );
  return { finding, scenarios };
}
