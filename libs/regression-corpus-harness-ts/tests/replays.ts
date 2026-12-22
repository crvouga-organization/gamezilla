import type { FindingRecord } from '@libs/exploratory-findings-server-ts/finding-record';
import type { TrackedFinding } from '@libs/exploratory-findings-server-ts/tracked-finding';
import type { Replayed } from '@libs/scenario-player-harness-ts/replay-request';
import type { ScenarioReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';

export const FINGERPRINT = '0123456789abcdef';
export const FOUND_AT = 'a'.repeat(40);

export const RECORDING: ScenarioReplay = {
  schema: 'gamezilla.scenario-replay',
  version: 1,
  fingerprint: FINGERPRINT,
  scenario: {
    target: 'services/purse',
    fidelity: 'in-process',
    seed: 3,
    input: null,
    network: null,
    steps: [
      { action: 'fill', args: [5] },
      { action: 'pay', args: [7] },
    ],
    decisions: null,
  },
};

export function played(changes: Partial<Replayed> = {}): Replayed {
  return {
    key: 'k',
    verdict: 'passes',
    detail: 'every invariant held',
    text: '',
    outcome: {
      scenario: RECORDING.scenario,
      failure: null,
      commands: { applied: 2, skipped: 0, idle: 0 },
    },
    ...changes,
  };
}

export function failing(fingerprint = FINGERPRINT): Replayed {
  return played({
    verdict:
      fingerprint === FINGERPRINT ? 'fails-as-recorded' : 'fails-differently',
    detail: 'purse.keeps-coins: the purse lost a coin',
    outcome: {
      scenario: RECORDING.scenario,
      failure: {
        phase: 'steps',
        step: 1,
        action: 'pay',
        virtualMs: 0,
        kind: 'invariant',
        invariant: 'purse.keeps-coins',
        errorName: 'Error',
        message: 'the purse lost a coin',
        frames: [],
        fingerprint,
      },
      commands: { applied: 2, skipped: 0, idle: 0 },
    },
  });
}

export function unplayed(
  verdict: 'unsupported' | 'inconclusive' | 'incompatible',
  detail = 'no local stack is running'
): Replayed {
  return played({ verdict, detail, outcome: null });
}

export function skipping(skipped: number): Replayed {
  return played({
    outcome: {
      scenario: RECORDING.scenario,
      failure: null,
      commands: { applied: 2 - skipped, skipped, idle: 0 },
    },
  });
}

const RECORD: FindingRecord = {
  schema: 'gamezilla.exploratory-finding-record',
  version: 1,
  fingerprints: [FINGERPRINT],
  synthetic: false,
  target: 'services/purse',
  domain: 'persistence',
  invariant: 'purse.keeps-coins',
  mechanisms: ['property-based'],
  severity: 'high',
  discovery: {
    sha: FOUND_AT,
    at: '2026-12-01T10:00:00.000Z',
    fidelity: 'in-process',
    campaign: 'c1/s1l1r1',
    strategy: 'broad',
    seed: 1,
    replayPath: null,
    runtime: 'bun-test',
    fastCheck: '4',
  },
  reproduction: 'confirmed',
  attempts: [],
  comparison: null,
  lastSeen: '2026-12-01T10:00:00.000Z',
  lastSha: FOUND_AT,
  occurrences: 1,
  runs: 1,
  history: [
    {
      at: '2026-12-01T10:00:00.000Z',
      finding: 'product-bug',
      by: 'c1',
      reasons: [],
    },
  ],
  resolution: null,
  returned: 0,
  reopened: 0,
  intended: false,
  replay: RECORDING,
};

export function tracked(
  record: Partial<FindingRecord> = {},
  number = 9
): TrackedFinding {
  return {
    record: { ...RECORD, ...record },
    issue: {
      number,
      title: 'The purse lost a coin',
      body: '',
      labels: ['source:exploratory-testing', 'finding:product-bug'],
      state: 'closed',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
      closedAt: '2026-12-01T12:00:00Z',
    },
  };
}
