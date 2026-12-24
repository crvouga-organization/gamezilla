import { withStoredContextIds } from '@platform/conformance-server/stored-contexts';
import type {
  Domain,
  Fidelity,
  Mechanism,
  Severity,
} from '@platform/deterministic-scenario-shared/taxonomy';
import type { FindingKind } from '@platform/exploratory-testing-shared/classify';
import type { Reproduction, Resolution } from './finding-states';

export type LabelSpec = {
  readonly name: string;
  readonly color: string;
  readonly description: string;
};

export const LABELS = {
  source: 'source:exploratory-testing',
  returned: 'regression:returned',
  selfTest: 'exploratory:self-test',
  ready: 'agent-ready',
  bug: 'bug',
  invalid: 'invalid',
} as const;

export const PRIORITY_LABELS: Readonly<Record<Severity, string>> = {
  critical: 'priority:p0',
  high: 'priority:p1',
  medium: 'priority:p2',
  low: 'priority:p3',
};

type GroupValues = {
  readonly exploratory: Mechanism;
  readonly fidelity: Fidelity;
  readonly domain: Domain;
  readonly finding: FindingKind;
  readonly reproduction: Reproduction;
  readonly resolution: Resolution;
};
export type LabelGroup = keyof GroupValues;

const FINDING_KIND_LABELS: Readonly<
  Record<FindingKind, readonly [color: string, description: string]>
> = {
  unconfirmed: ['fbca04', 'Seen, but not yet shown whose defect it is'],
  'product-bug': ['b60205', 'Evidence shows the product breaks its contract'],
  'simulator-bug': ['d4c5f9', 'The simulation behaves unlike production'],
  'invalid-invariant': ['d4c5f9', 'The invariant or property itself is wrong'],
  'generator-bug': ['d4c5f9', 'The generator or reference model is wrong'],
  'infrastructure-bug': ['d4c5f9', 'The testing infrastructure is defective'],
  'fidelity-discrepancy': ['d4c5f9', 'Two fidelities disagree, cause unknown'],
  unreproducible: ['cccccc', 'No replay showed the failure again'],
  'false-positive': ['cccccc', 'The behaviour is intended'],
  duplicate: ['cccccc', 'The same defect as another finding'],
};

const MECHANISM_LABELS: Readonly<Record<Mechanism, string>> = {
  'property-based': 'Found by checking a law on generated inputs',
  'model-based': 'Found by generated histories of actions',
  invariant: 'Found by an invariant watched during a scenario',
  'fault-injection': 'Found while infrastructure faults were injected',
  concurrency: 'Found by trying another order of concurrent work',
  metamorphic: 'Found by comparing related executions',
  differential: 'Found by comparing with an independent model',
  'cross-fidelity': 'Found by comparing the simulation with a real stack',
};

const FIDELITY_LABELS: Readonly<Record<Fidelity, string>> = {
  'in-process': 'Discovered in the in-process simulation',
  localhost: 'Discovered on a real local stack',
};

const DOMAIN_LABELS: Readonly<Record<Domain, string>> = {
  gameplay: 'Correctness domain: rules and progress of a game',
  multiplayer: 'Correctness domain: several players in one game',
  matchmaking: 'Correctness domain: pairing players',
  spaces: 'Correctness domain: shared spaces',
  realtime: 'Correctness domain: live updates and ordering',
  auth: 'Correctness domain: identity and permissions',
  persistence: 'Correctness domain: stored data',
  ui: 'Correctness domain: what the interface shows and does',
  recovery: 'Correctness domain: getting back to a good state',
  resources: 'Correctness domain: bounded and released resources',
  'test-infrastructure': 'Correctness domain: the testing system itself',
};

const REPRODUCTION_LABELS: Readonly<Record<Reproduction, string>> = {
  confirmed: 'The recorded scenario fails whenever it is replayed',
  pending: 'The scenario has not been replayed successfully yet',
  failed: 'Replays of the recorded scenario do not fail',
};

const RESOLUTION_LABELS: Readonly<Record<Resolution, string>> = {
  fixed: 'Fix merged; the original scenario now passes on main',
  duplicate: 'Tracked by another finding',
  'false-positive': 'Not a defect; the check was corrected',
  'not-reproducible': 'Could not be reproduced and did not come back',
  'expected-behavior': 'The behaviour is intended and documented',
};

export function labelFor<G extends LabelGroup>(
  group: G,
  value: GroupValues[G]
): string {
  return `${group}:${value}`;
}

function describedGroup(
  group: LabelGroup,
  color: string,
  descriptions: Readonly<Record<string, string>>
): readonly LabelSpec[] {
  return Object.entries(descriptions).map(([value, description]) => ({
    name: `${group}:${value}`,
    color,
    description,
  }));
}

export const EXPLORATORY_LABELS: readonly LabelSpec[] = [
  {
    name: LABELS.source,
    color: '5319e7',
    description: 'Discovered by exploratory testing. Never removed',
  },
  {
    name: LABELS.returned,
    color: 'b60205',
    description: 'A verified fix stopped working and the defect is back',
  },
  {
    name: LABELS.selfTest,
    color: 'ededed',
    description: 'A self-test of the issue lifecycle, not a real finding',
  },
  ...describedGroup('exploratory', 'bfd4f2', MECHANISM_LABELS),
  ...describedGroup('fidelity', 'c5def5', FIDELITY_LABELS),
  ...describedGroup('domain', 'c2e0c6', DOMAIN_LABELS),
  ...Object.entries(FINDING_KIND_LABELS).map(
    ([value, [color, description]]) => ({
      name: `finding:${value}`,
      color,
      description,
    })
  ),
  ...describedGroup('reproduction', 'fef2c0', REPRODUCTION_LABELS),
  ...describedGroup('resolution', '0e8a16', RESOLUTION_LABELS),
];

export function areaLabels(
  targetId: string,
  available: readonly string[]
): readonly string[] {
  const areas = withStoredContextIds(targetId)
    .split(/[/@:]/)
    .map((part) => `area:${part}`);
  return available.filter((label) => areas.includes(label));
}

export function labelsIn(
  labels: readonly string[],
  group: LabelGroup
): readonly string[] {
  return labels.filter((label) => label.startsWith(`${group}:`));
}

export function valueIn<T extends string>(
  labels: readonly string[],
  group: LabelGroup,
  allowed: readonly T[]
): T | null {
  const values = labelsIn(labels, group).map((label) =>
    label.slice(group.length + 1)
  );
  return allowed.find((entry) => values.includes(entry)) ?? null;
}
