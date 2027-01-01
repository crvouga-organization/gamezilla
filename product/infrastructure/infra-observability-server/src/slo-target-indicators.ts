import { is } from '@platform/observability-archive-shared/metric-selector';
import {
  EXPERIENCE_OS_DIMENSION,
  EXPERIENCE_TARGET_DIMENSION,
  EXPERIENCE_TARGET_METRIC,
  type ExperienceTargetId,
  SERVICE_TARGET_DIMENSION,
  SERVICE_TARGET_METRIC,
  type ServiceTargetId,
} from '@platform/observability-shared/experience-metrics';
import {
  type SYNC_PERFORMANCE_TARGETS,
  SYNC_PHASE_METRIC,
  type SYNC_PHASE_TARGETS,
  SYNC_TARGET_METRIC,
  type SyncCohort,
} from '@platform/observability-shared/metric-contract';
import type {
  CounterRatioIndicator,
  FailureCount,
  Matcher,
} from './slo-indicators';

const GOOD_OUTCOME: readonly Matcher[] = [is('app.outcome', 'good')];

const BAD_OUTCOME_COUNTS: FailureCount = { window: '15m', push: 3, page: 6 };

const CRASH_FAILURE_COUNTS: FailureCount = { window: '15m', push: 1, page: 3 };

function judgedTarget(input: {
  readonly sli: string;
  readonly owner: string;
  readonly metric: string;
  readonly scope: readonly Matcher[];
  readonly sliceBy: string | null;
  readonly minimumEventsPerHour: number;
  readonly investigate?: 'errors' | 'slow';
  readonly failureCounts?: FailureCount;
}): CounterRatioIndicator {
  const counts = input.failureCounts;
  return {
    kind: 'counter-ratio',
    sli: input.sli,
    owner: input.owner,
    evidence: 'people',
    minimumEventsPerHour: input.minimumEventsPerHour,
    investigate: input.investigate ?? 'slow',
    sliceBy: input.sliceBy,
    cadence: 'standard',
    ...(counts === undefined ? {} : { failureCounts: counts }),
    metric: input.metric,
    scope: input.scope,
    good: GOOD_OUTCOME,
  };
}

function deviceTarget(input: {
  readonly sli: string;
  readonly target: ExperienceTargetId;
  readonly owner: string;
  readonly investigate?: 'errors' | 'slow';
  readonly failureCounts?: FailureCount;
}): CounterRatioIndicator {
  return judgedTarget({
    sli: input.sli,
    owner: input.owner,
    metric: EXPERIENCE_TARGET_METRIC.name,
    scope: [is(EXPERIENCE_TARGET_DIMENSION, input.target)],
    sliceBy: EXPERIENCE_OS_DIMENSION,
    minimumEventsPerHour: 30,
    ...(input.investigate === undefined
      ? {}
      : { investigate: input.investigate }),
    failureCounts: input.failureCounts ?? BAD_OUTCOME_COUNTS,
  });
}

function serviceTarget(input: {
  readonly sli: string;
  readonly target: ServiceTargetId;
  readonly owner: string;
}): CounterRatioIndicator {
  return judgedTarget({
    sli: input.sli,
    owner: input.owner,
    metric: SERVICE_TARGET_METRIC.name,
    scope: [is(SERVICE_TARGET_DIMENSION, input.target)],
    sliceBy: null,
    minimumEventsPerHour: 5,
    failureCounts: BAD_OUTCOME_COUNTS,
  });
}

function zeroToleranceServiceTarget(input: {
  readonly sli: string;
  readonly target: ServiceTargetId;
  readonly owner: string;
}): CounterRatioIndicator {
  return judgedTarget({
    sli: input.sli,
    owner: input.owner,
    metric: SERVICE_TARGET_METRIC.name,
    scope: [is(SERVICE_TARGET_DIMENSION, input.target)],
    sliceBy: null,
    minimumEventsPerHour: 5,
  });
}

function syncTarget(input: {
  readonly sli: string;
  readonly target: (typeof SYNC_PERFORMANCE_TARGETS)[number]['id'];
  readonly cohort: Extract<SyncCohort, 'foreground' | 'server'>;
}): CounterRatioIndicator {
  return judgedTarget({
    sli: input.sli,
    owner: 'runtime',
    metric: SYNC_TARGET_METRIC.name,
    scope: [
      is('app.sync.target', input.target),
      is('app.sync.cohort', input.cohort),
    ],
    sliceBy: null,
    minimumEventsPerHour: input.cohort === 'server' ? 30 : 10,
    failureCounts: BAD_OUTCOME_COUNTS,
  });
}

export function syncPhase(
  target: (typeof SYNC_PHASE_TARGETS)[number]['id']
): CounterRatioIndicator {
  return judgedTarget({
    sli: target,
    owner: 'runtime',
    metric: SYNC_PHASE_METRIC.name,
    scope: [is('app.sync.target', target), is('app.sync.cohort', 'foreground')],
    sliceBy: null,
    minimumEventsPerHour: 10,
  });
}

export const JUDGED_TARGET_INDICATORS: readonly CounterRatioIndicator[] = [
  deviceTarget({
    sli: 'cold-launches-usable-within-a-second',
    target: 'cold-launch-fast',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'cold-launches-usable-within-two-seconds',
    target: 'cold-launch-tail',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'relaunches-usable-within-half-a-second',
    target: 'relaunch-fast',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'relaunches-usable-within-a-second',
    target: 'relaunch-tail',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'first-paint-within-three-quarters-of-a-second',
    target: 'first-paint-fast',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'startups-within-the-code-budget',
    target: 'startup-code-size',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'taps-and-keys-shown-within-fifty-milliseconds',
    target: 'input-fast',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'taps-and-keys-shown-within-a-fifth-of-a-second',
    target: 'input-tail',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'screens-open-within-a-tenth-of-a-second',
    target: 'screen-open-fast',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'screens-open-within-three-tenths-of-a-second',
    target: 'screen-open-tail',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'screens-returned-to-within-a-tenth-of-a-second',
    target: 'screen-return-fast',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'resizing-keeps-up',
    target: 'resize-frame',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'minutes-on-screen-without-a-freeze',
    target: 'minute-without-freeze',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'minutes-on-screen-without-lag',
    target: 'minute-without-lag',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'screens-that-stay-still',
    target: 'layout-stable',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'visits-without-a-crash',
    target: 'session-without-crash',
    owner: 'runtime',
    investigate: 'errors',
    failureCounts: CRASH_FAILURE_COUNTS,
  }),
  deviceTarget({
    sli: 'screens-download-without-error',
    target: 'screen-download-succeeds',
    owner: 'runtime',
    investigate: 'errors',
    failureCounts: CRASH_FAILURE_COUNTS,
  }),
  deviceTarget({
    sli: 'requests-that-reach-the-app',
    target: 'device-request-success',
    owner: 'runtime',
    investigate: 'errors',
  }),
  deviceTarget({
    sli: 'device-storage-opens',
    target: 'local-database-opens',
    owner: 'runtime',
    investigate: 'errors',
    failureCounts: CRASH_FAILURE_COUNTS,
  }),
  deviceTarget({
    sli: 'idle-memory-within-budget',
    target: 'idle-memory',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'idle-spells-that-stay-quiet',
    target: 'idle-quiet',
    owner: 'runtime',
  }),
  syncTarget({
    sli: 'own-changes-shown-within-twenty-five-milliseconds',
    target: 'local-write-fast',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'own-changes-shown-within-fifty-milliseconds',
    target: 'local-write-tail',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'loads-within-a-hundred-and-fifty-milliseconds',
    target: 'read-fast',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'loads-within-two-fifths-of-a-second',
    target: 'read-tail',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'loads-within-a-second',
    target: 'read-deadline',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'saves-confirmed-within-a-hundred-and-fifty-milliseconds',
    target: 'write-fast',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'saves-confirmed-within-two-fifths-of-a-second',
    target: 'write-tail',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'saves-confirmed-within-a-second',
    target: 'write-deadline',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'others-changes-shown-within-a-hundred-and-fifty-milliseconds',
    target: 'peer-fast',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'others-changes-shown-within-half-a-second',
    target: 'peer-tail',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'reconnects-within-a-second',
    target: 'reconnect-fast',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'reconnects-within-two-and-a-half-seconds',
    target: 'reconnect-tail',
    cohort: 'foreground',
  }),
  syncTarget({
    sli: 'stored-answers-within-fifteen-milliseconds',
    target: 'database-fast',
    cohort: 'server',
  }),
  syncTarget({
    sli: 'stored-answers-within-fifty-milliseconds',
    target: 'database-tail',
    cohort: 'server',
  }),
  syncTarget({
    sli: 'changes-sent-on-within-a-hundred-and-fifty-milliseconds',
    target: 'delivery-fast',
    cohort: 'server',
  }),
  syncTarget({
    sli: 'changes-sent-on-within-half-a-second',
    target: 'delivery-tail',
    cohort: 'server',
  }),
  deviceTarget({
    sli: 'reconnections-that-succeed',
    target: 'reconnect-succeeds',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'waiting-changes-sent-within-five-seconds',
    target: 'pending-change-delivered',
    owner: 'runtime',
  }),
  zeroToleranceServiceTarget({
    sli: 'changes-kept-exactly',
    target: 'change-kept-exactly',
    owner: 'runtime',
  }),
  deviceTarget({
    sli: 'play-refreshes-on-time',
    target: 'play-frame',
    owner: 'games',
  }),
  deviceTarget({
    sli: 'matched-games-ready-within-two-and-a-half-seconds',
    target: 'matched-game-ready',
    owner: 'games',
  }),
  deviceTarget({
    sli: 'next-puzzles-ready-within-half-a-second',
    target: 'next-puzzle-ready',
    owner: 'games',
  }),
  serviceTarget({
    sli: 'queued-work-started-within-a-minute',
    target: 'queued-work-starts',
    owner: 'runtime',
  }),
  zeroToleranceServiceTarget({
    sli: 'deliveries-not-given-up',
    target: 'delivery-not-given-up',
    owner: 'runtime',
  }),
  serviceTarget({
    sli: 'notices-delivered-within-a-minute',
    target: 'notice-delivered',
    owner: 'runtime',
  }),
  serviceTarget({
    sli: 'payment-confirmations-handled',
    target: 'payment-confirmation-handled',
    owner: 'billing',
  }),
  serviceTarget({
    sli: 'access-within-thirty-seconds-of-paying',
    target: 'access-after-payment',
    owner: 'billing',
  }),
  serviceTarget({
    sli: 'subscription-changes-shown-within-fifteen-minutes',
    target: 'subscription-reflected',
    owner: 'billing',
  }),
  zeroToleranceServiceTarget({
    sli: 'privacy-requests-done-on-time',
    target: 'privacy-request-on-time',
    owner: 'profile',
  }),
];
