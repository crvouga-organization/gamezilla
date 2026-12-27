import type { FindingRecord } from '@product/exploratory-findings-server/finding-record';
import type {
  TrackedFinding,
  TrackedIssue,
} from '@product/exploratory-findings-server/tracked-finding';
import type { ExplorationState } from '@product/exploratory-testing-harness/exploration-state';
import type { Generation } from '@product/exploratory-testing-harness/generation';
import { NO_VOLUME } from '@product/exploratory-testing-harness/generation';
import type { HealthFacts } from '../src/health-signals';
import { workflowRun } from './fake-github';
import { NOW } from './surroundings';

const HOUR_MS = 3_600_000;
const SHA = 'c'.repeat(40);

export function hoursAgo(hours: number): string {
  return new Date(NOW - hours * HOUR_MS).toISOString();
}

export function generation(
  number: number,
  changes: Partial<Generation> = {}
): Generation {
  return {
    generation: number,
    campaign: `c${String(number)}`,
    profile: 'standard',
    sha: SHA,
    startedAt: hoursAgo(21 - number),
    endedAt: hoursAgo(20.5 - number),
    url: 'https://github.com/example/repo/actions/runs/1',
    lanes: { finished: 16 },
    runners: 4,
    lostRunners: 0,
    yielded: 0,
    volume: {
      ...NO_VOLUME,
      runnerMs: 2 * HOUR_MS,
      laneMs: 8 * HOUR_MS,
      scenarioMs: 6 * HOUR_MS,
      scenarios: 1_000,
      commands: 80_000,
      determinismAudits: 40,
    },
    coverage: {},
    comparisons: number % 10 === 0 ? { agrees: 8, inconclusive: 3 } : {},
    problems: [],
    ...changes,
  };
}

export function state(
  recent: readonly Generation[],
  changes: Partial<ExplorationState> = {}
): ExplorationState {
  return {
    schema: 'exploration-state',
    version: 1,
    generation: 20,
    sha: SHA,
    updatedAt: hoursAgo(0.5),
    corpus: [],
    coverage: {
      'services/purse': {
        'act:pay': [90, 20],
        'inv:purse.keeps-coins': [90, 20],
      },
    },
    sightings: {},
    candidates: [],
    history: {
      since: hoursAgo(200),
      recent: [...recent],
      days: [],
      months: [],
    },
    ...changes,
  };
}

const RECORD: FindingRecord = {
  schema: 'exploratory-finding-record',
  version: 1,
  fingerprints: ['a'.repeat(16)],
  synthetic: false,
  target: 'services/purse',
  domain: 'persistence',
  invariant: 'purse.keeps-coins',
  mechanisms: ['property-based'],
  severity: 'high',
  discovery: {
    sha: SHA,
    at: hoursAgo(200),
    fidelity: 'in-process',
    campaign: 'c1/s1l1r1',
    strategy: 'broad',
    seed: 1,
    replayPath: null,
    runtime: 'bun-test',
    fastCheck: '4',
  },
  shrunk: null,
  reproduction: 'confirmed',
  attempts: [],
  comparison: null,
  lastSeen: hoursAgo(1),
  lastSha: SHA,
  occurrences: 3,
  runs: 2,
  history: [
    { at: hoursAgo(200), finding: 'unconfirmed', by: 'c1', reasons: [] },
  ],
  resolution: null,
  returned: 0,
  reopened: 0,
  intended: false,
  replay: null,
};

export function finding(
  labels: readonly string[],
  issue: Partial<TrackedIssue> = {}
): TrackedFinding {
  return {
    record: RECORD,
    issue: {
      number: 9,
      title: 'a finding',
      body: '',
      labels: ['source:exploratory-testing', ...labels],
      state: 'open',
      createdAt: hoursAgo(10),
      updatedAt: hoursAgo(1),
      closedAt: null,
      ...issue,
    },
  };
}

const RECENT = Array.from({ length: 20 }, (_, at) => generation(at + 1));

export const HEALTHY: HealthFacts = {
  now: NOW,
  state: state(RECENT),
  targets: [
    {
      id: 'services/purse',
      group: 'services',
      sources: ['platform/db/purse-shared'],
      actions: ['pay'],
      faults: [],
      networks: [],
      invariants: ['purse.keeps-coins'],
      fidelities: ['in-process', 'localhost'],
      gaps: {},
    },
  ],
  exploration: [
    workflowRun({ status: 'in_progress', conclusion: null }),
    workflowRun({ updated_at: hoursAgo(0.5) }),
  ],
  regression: [workflowRun({ updated_at: hoursAgo(1) })],
  contracts: [workflowRun({ updated_at: hoursAgo(20) })],
  healthRuns: 20,
  switchedOff: [],
  findings: [finding(['finding:product-bug'])],
};

export const RECENT_GENERATIONS: readonly Generation[] = RECENT;
