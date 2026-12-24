import type { Layer, SpecKind } from '@platform/conformance-shared/evidence';
import type { Proof } from '@platform/conformance-shared/proofs';

export type SpecSubset =
  | 'all'
  | 'accessibility'
  | 'journeys'
  | 'acceptance'
  | 'permissions';

export type EvidenceRule = {
  readonly type: 'evidence';
  readonly kind: SpecKind;
  readonly layer: Layer;
  readonly runs: 'harness' | 'live' | 'any';
  readonly subset: SpecSubset;
  readonly obligation?: RegExp;
  readonly everyScenario?: boolean;
};

export type Rule =
  | EvidenceRule
  | {
      readonly type:
        | 'closure'
        | 'product-routes'
        | 'gates'
        | 'capabilities'
        | 'permission-coverage'
        | 'adapters'
        | 'conformance-verifications';
    };

export type LineDefinition = {
  readonly section: Layer;
  readonly label: string;
  readonly feeds: readonly Proof[];
  readonly rule: Rule;
};

export const SERVER_AGREEMENT = /^agree:[^:]+:.*server/i;

function evidence(
  rule: Omit<EvidenceRule, 'type' | 'subset'> & { readonly subset?: SpecSubset }
): EvidenceRule {
  return { type: 'evidence', subset: 'all', ...rule };
}

export const LINES = {
  manifest: {
    section: 'specification',
    label: 'vocabulary / manifest',
    feeds: [{ task: '@platform/workspace-cli-harness#ci:conformance' }],
    rule: { type: 'closure' },
  },
  'decision-analysis': {
    section: 'specification',
    label: 'DMN completeness & consistency',
    feeds: [{ kind: 'decisions' }],
    rule: evidence({
      kind: 'decisions',
      layer: 'specification',
      runs: 'harness',
    }),
  },
  'objective-validity': {
    section: 'specification',
    label: 'OpenSLO objectives well-formed',
    feeds: [{ kind: 'objectives' }],
    rule: evidence({ kind: 'objectives', layer: 'specification', runs: 'any' }),
  },
  'decision-conformance': {
    section: 'implementation',
    label: 'generated decision conformance',
    feeds: [{ kind: 'decisions' }],
    rule: evidence({
      kind: 'decisions',
      layer: 'implementation',
      runs: 'harness',
    }),
  },
  'permission-enforcement': {
    section: 'implementation',
    label: 'permission enforcement',
    feeds: [{ kind: 'decisions' }],
    rule: evidence({
      kind: 'decisions',
      layer: 'implementation',
      runs: 'harness',
      subset: 'permissions',
      obligation: SERVER_AGREEMENT,
    }),
  },
  accessibility: {
    section: 'implementation',
    label: 'accessibility conformance',
    feeds: [{ kind: 'accessibility' }],
    rule: evidence({
      kind: 'behavior',
      layer: 'system',
      runs: 'harness',
      subset: 'accessibility',
      everyScenario: true,
    }),
  },
  acceptance: {
    section: 'system',
    label: 'Gherkin acceptance',
    feeds: [{ kind: 'behavior' }],
    rule: evidence({
      kind: 'behavior',
      layer: 'system',
      runs: 'harness',
      subset: 'acceptance',
      everyScenario: true,
    }),
  },
  journeys: {
    section: 'system',
    label: 'cross-context journeys',
    feeds: [{ spec: 'product/journeys/specs/critical-journeys.feature' }],
    rule: evidence({
      kind: 'behavior',
      layer: 'system',
      runs: 'harness',
      subset: 'journeys',
      everyScenario: true,
    }),
  },
  'product-routes': {
    section: 'system',
    label: 'model journeys observed in the product',
    feeds: [{ kind: 'behavior' }],
    rule: { type: 'product-routes' },
  },
  'harness-objectives': {
    section: 'system',
    label: 'quality objectives in controlled simulations',
    feeds: [{ kind: 'objectives' }],
    rule: evidence({
      kind: 'objectives',
      layer: 'implementation',
      runs: 'harness',
    }),
  },
  synthetics: {
    section: 'release',
    label: 'production-safe synthetics',
    feeds: [
      { live: 'product/journeys/specs/critical-journeys.feature' },
      { live: 'product/app-shell/specs/serving-people.feature' },
    ],
    rule: evidence({
      kind: 'behavior',
      layer: 'release',
      runs: 'live',
      everyScenario: true,
    }),
  },
  'live-objectives': {
    section: 'release',
    label: 'OpenSLO readiness from live observations',
    feeds: [
      { live: 'product/app-shell/specs/availability.openslo.yaml' },
      { live: 'product/app-shell/specs/request-speed.openslo.yaml' },
      { live: 'product/app-shell/specs/request-success.openslo.yaml' },
    ],
    rule: evidence({ kind: 'objectives', layer: 'release', runs: 'live' }),
  },
  'release-gates': {
    section: 'release',
    label: 'release engineering gates',
    feeds: [],
    rule: { type: 'gates' },
  },
  capabilities: {
    section: 'completeness',
    label: 'declared capabilities',
    feeds: [{ kind: 'decisions' }],
    rule: { type: 'capabilities' },
  },
  'permission-coverage': {
    section: 'completeness',
    label: 'permission coverage',
    feeds: [{ kind: 'decisions' }],
    rule: { type: 'permission-coverage' },
  },
  adapters: {
    section: 'completeness',
    label: 'required adapters',
    feeds: [{ task: '@platform/workspace-cli-harness#ci:specs' }],
    rule: { type: 'adapters' },
  },
  'conformance-verifications': {
    section: 'completeness',
    label: 'required conformance verifications',
    feeds: [{ task: '@platform/workspace-cli-harness#ci:conformance' }],
    rule: { type: 'conformance-verifications' },
  },
} as const satisfies Readonly<Record<string, LineDefinition>>;

export type LineId = keyof typeof LINES;
