import type { HarnessAuthStatus } from './client-factory-parts';
import type { HarnessCorruptionVariant } from './corruption-faults';
import type { HarnessPubsubFault } from './edge-fault-pubsub';
import type { HarnessHttpFault } from './edge-faults';
import { DST_FAULTS, RELIABLE_FAULTS } from './faults';
import { VERDICT_CORRUPTIONS } from './hostile-responses';
import type { HarnessTraffic } from './traffic';

export const CRASH_EVENTS = [
  'afterNextSyncResponseDelivered',
  'afterNextMutateResolved',
  'afterNextMutationsPostAccepted',
  'onNextTimerTickWhileSyncUndelivered',
  'onNextEngineOpenAfterCacheWipe',
  'beforeNextLocalWriteCommit',
  'afterNextLocalWriteCommit',
] as const;

export const CORRUPTION_VARIANTS: readonly HarnessCorruptionVariant[] = [
  'truncatedJson',
  'garbageString',
  'flipField',
];

const ROUTES = ['mutations', 'query'] as const;

const HTTP_BY_KIND = {
  dropMutationsResponse: [{ kind: 'dropMutationsResponse' }],
  dropQueryResponse: [{ kind: 'dropQueryResponse' }],
  failMutationsAfterCommit: [{ kind: 'failMutationsAfterCommit' }],
  failMutationsInsideTxnAfter: [
    { kind: 'failMutationsInsideTxnAfter', after: 0 },
  ],
  invalidMutationsBody: [{ kind: 'invalidMutationsBody' }],
  serverErrorOnNext: ROUTES.map((route) => ({
    kind: 'serverErrorOnNext',
    route,
  })),
  corruptMutationsResponse: CORRUPTION_VARIANTS.map((variant) => ({
    kind: 'corruptMutationsResponse',
    variant,
  })),
  corruptQueryResponse: CORRUPTION_VARIANTS.map((variant) => ({
    kind: 'corruptQueryResponse',
    variant,
  })),
  rateLimited: ROUTES.map((route) => ({
    kind: 'rateLimited',
    route,
    retryAfterMs: route === 'query' ? 1_000 : 2_000,
  })),
  abortResponseBody: ROUTES.map((route) => ({
    kind: 'abortResponseBody',
    route,
  })),
  batchTooLarge: [{ kind: 'batchTooLarge' }],
  authExpiredInFlight: ROUTES.map((route) => ({
    kind: 'authExpiredInFlight',
    route,
  })),
  captivePortal: ROUTES.map((route) => ({ kind: 'captivePortal', route })),
  forbidden: ROUTES.map((route) => ({ kind: 'forbidden', route })),
  dropRequest: ROUTES.map((route) => ({ kind: 'dropRequest', route })),
  corruptVerdicts: VERDICT_CORRUPTIONS.map((variant) => ({
    kind: 'corruptVerdicts',
    variant,
  })),
} satisfies {
  [K in HarnessHttpFault['kind']]: readonly Extract<
    HarnessHttpFault,
    { kind: K }
  >[];
};

export const HTTP_FAULTS: readonly HarnessHttpFault[] =
  Object.values(HTTP_BY_KIND).flat();

export function httpVariants(
  kind: HarnessHttpFault['kind'],
  route?: 'mutations' | 'query'
): readonly HarnessHttpFault[] {
  return HTTP_BY_KIND[kind].filter(
    (fault) => !('route' in fault) || route === fault.route
  );
}

const PUBSUB_FAULTS_BASE: readonly HarnessPubsubFault[] = [
  ...CORRUPTION_VARIANTS.map((variant) => ({
    kind: 'corruptPubsubPayload' as const,
    variant,
  })),
  { kind: 'duplicatePublish', count: 1 },
];

export function pubsubFaults(
  fuzzDropTopic?: string
): readonly HarnessPubsubFault[] {
  if (fuzzDropTopic === undefined || fuzzDropTopic.length === 0) {
    return PUBSUB_FAULTS_BASE;
  }
  return [
    ...PUBSUB_FAULTS_BASE,
    { kind: 'dropTopic', topic: fuzzDropTopic, count: 1 },
  ];
}
export const STORAGE_TAMPERS = [
  'corruptCheckpoint',
  'flipDomainRow',
  'corruptQueuedArgs',
  'corruptLastHash',
] as const;

export const SCHEMA_VARIANTS = [
  'baseline',
  'extraColumn',
  'extraTable',
  'epochBump',
] as const;

export const AUTH_STATUSES: readonly HarnessAuthStatus[] = [
  'valid',
  'expired',
  'refreshUnavailable',
  'revoked',
];

export const STORAGE_PRESSURES = [
  'sqliteFull',
  'tornTxnAfterStatement',
] as const;

export const SKEW_MS_VALUES = [
  -86_400_000, -3_600_000, -60_000, 0, 60_000, 3_600_000, 86_400_000,
] as const;

export const HOLD_TRAFFIC: readonly HarnessTraffic[] = ['live', 'sync', 'all'];

const MILD_NET_FAULTS = {
  dropProbability: 0.05,
  reorderWindow: 2,
  partitionProbability: 0.02,
} as const;

export const NETWORK_PROFILES = {
  mild: { ...RELIABLE_FAULTS, ...MILD_NET_FAULTS },
  slow: { ...RELIABLE_FAULTS, latencyMeanMs: 60, latencyJitterMs: 40 },
  unreliable: DST_FAULTS,
};

export type NetworkProfile = keyof typeof NETWORK_PROFILES;
