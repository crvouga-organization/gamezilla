import { ROUTE_GROUPS } from '@libs/observability-shared-ts/route-groups';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  BUG_REPORT_SEND_DURATION_METRIC,
  BUG_REPORT_SENDS_METRIC,
} from '@pkgs/feedback-server-ts/send-metrics';
import type {
  MetricMatcher,
  MetricSelector,
} from '@pkgs/observability-archive-shared-ts/metric-selector';
import { is } from '@pkgs/observability-archive-shared-ts/metric-selector';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import {
  BILLING_CALLBACKS_METRIC,
  PROVIDER_UNAVAILABLE_METRIC,
  RECONCILIATION_BACKLOG_METRIC,
  RECONCILIATION_OLDEST_AGE_METRIC,
  RECONCILIATION_ROUNDS_METRIC,
  RECONCILIATION_SCAN_AGE_METRIC,
  WEBHOOK_TIMELINESS_METRIC,
} from '@pkgs/observability-root-shared-ts/billing-metrics';
import {
  EXPERIENCE_TARGET_METRIC,
  SERVICE_TARGET_METRIC,
} from '@pkgs/observability-root-shared-ts/experience-metrics';
import { httpMetricContracts } from '@pkgs/observability-root-shared-ts/http-metrics';
import type { MetricContract } from '@pkgs/observability-root-shared-ts/metric-contract';
import { SYNC_TARGET_METRIC } from '@pkgs/observability-root-shared-ts/metric-contract';
import { MUTATION_REPLAYS_METRIC } from '@pkgs/observability-root-shared-ts/mutation-metrics';
import {
  OUTBOX_DELIVERIES_EXHAUSTED_METRIC,
  OUTBOX_DRAIN_RUNS_METRIC,
  OUTBOX_READY_AGE_METRIC,
} from '@pkgs/observability-root-shared-ts/outbox-metrics';
import {
  EXPORT_ATTEMPTS_METRIC,
  pipelineHeartbeatContract,
  SCHEMA_VIOLATIONS_METRIC,
} from '@pkgs/observability-root-shared-ts/pipeline-metrics';
import { CI_WORKFLOW_METRIC } from './ci-workflow-results';
import {
  PROBE_CERT_EXPIRY_METRIC,
  PROBE_DURATION_METRIC,
  PROBE_SUCCESS_METRIC,
} from './probe-metrics';
import { SYNTHETIC_CHECK_METRIC } from './synthetic-checks';

export type EmittedMetric = {
  readonly contract: MetricContract;
  readonly openDimensions: readonly string[];
};

const http = httpMetricContracts(ROUTE_GROUPS);
const heartbeat = pipelineHeartbeatContract('');

function emitted(
  contract: MetricContract,
  openDimensions: readonly string[] = []
): EmittedMetric {
  return { contract, openDimensions };
}

export const EMITTED_METRICS: readonly EmittedMetric[] = [
  emitted(SYNC_TARGET_METRIC),
  emitted(EXPERIENCE_TARGET_METRIC),
  emitted(SERVICE_TARGET_METRIC),
  emitted(http.requests),
  emitted(http.duration),
  emitted(MUTATION_REPLAYS_METRIC),
  emitted(heartbeat, Object.keys(heartbeat.dimensions)),
  emitted(EXPORT_ATTEMPTS_METRIC),
  emitted(SCHEMA_VIOLATIONS_METRIC),
  emitted(OUTBOX_DELIVERIES_EXHAUSTED_METRIC),
  emitted(OUTBOX_DRAIN_RUNS_METRIC),
  emitted(OUTBOX_READY_AGE_METRIC),
  emitted(BILLING_CALLBACKS_METRIC),
  emitted(RECONCILIATION_BACKLOG_METRIC),
  emitted(RECONCILIATION_OLDEST_AGE_METRIC),
  emitted(RECONCILIATION_SCAN_AGE_METRIC),
  emitted(RECONCILIATION_ROUNDS_METRIC),
  emitted(PROVIDER_UNAVAILABLE_METRIC),
  emitted(WEBHOOK_TIMELINESS_METRIC),
  emitted(BUG_REPORT_SENDS_METRIC),
  emitted(BUG_REPORT_SEND_DURATION_METRIC),
  emitted(SYNTHETIC_CHECK_METRIC),
  emitted(CI_WORKFLOW_METRIC),
  emitted(PROBE_SUCCESS_METRIC),
  emitted(PROBE_DURATION_METRIC),
  emitted(PROBE_CERT_EXPIRY_METRIC),
];

export function emittedMetric(name: string): EmittedMetric {
  const found = EMITTED_METRICS.find((m) => m.contract.name === name);
  if (found === undefined) {
    throw new Error(
      `observability: no emitted metric named ${name} (${EMITTED_METRICS.map((m) => m.contract.name).join(', ')})`
    );
  }
  return found;
}

export function matcherIssues(
  metric: EmittedMetric,
  matcher: MetricMatcher
): readonly string[] {
  const { contract } = metric;
  const vocabulary = contract.dimensions[matcher.key];
  if (vocabulary === undefined) {
    return [
      `${contract.name} has no dimension ${matcher.key} (it has ${Object.keys(contract.dimensions).join(', ') || 'none'})`,
    ];
  }
  if (matcher.values.length === 0) {
    return [`the ${matcher.key} matcher selects nothing`];
  }
  if (metric.openDimensions.includes(matcher.key)) return [];
  return matcher.values
    .filter((value) => !vocabulary.includes(value))
    .map(
      (value) =>
        `${matcher.key} is never "${value}" (it is one of ${vocabulary.join(', ')})`
    );
}

export function environmentSelector(input: {
  readonly metric: string;
  readonly environment: string;
  readonly where: readonly MetricMatcher[];
}): MetricSelector {
  assert.ok(
    input.environment.trim() !== '',
    `observability: a question about ${input.metric} needs an environment`
  );
  const metric = emittedMetric(input.metric);
  const issues = input.where.flatMap((matcher) =>
    matcherIssues(metric, matcher)
  );
  if (issues.length > 0) {
    throw new Error(
      `observability: a question about ${input.metric} cannot match anything: ${issues.join('; ')}`
    );
  }
  return {
    name: input.metric,
    where: [
      is(ATTR.DEPLOYMENT_ENVIRONMENT_NAME, input.environment),
      ...input.where,
    ],
  };
}
