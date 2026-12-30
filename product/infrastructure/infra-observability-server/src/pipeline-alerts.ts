import type { LabeledSeries } from '@platform/observability-archive-shared/metric-query';
import {
  maxOf,
  minOf,
} from '@platform/observability-archive-shared/metric-query';
import type { MetricMatcher } from '@platform/observability-archive-shared/metric-selector';
import { is } from '@platform/observability-archive-shared/metric-selector';
import {
  BILLING_CALLBACKS_METRIC,
  PROVIDER_UNAVAILABLE_METRIC,
  RECONCILIATION_BACKLOG_METRIC,
  WEBHOOK_TIMELINESS_METRIC,
} from '@platform/observability-shared/billing-metrics';
import {
  OUTBOX_DELIVERIES_EXHAUSTED_METRIC,
  OUTBOX_DRAIN_RUNS_METRIC,
  OUTBOX_READY_AGE_METRIC,
} from '@platform/observability-shared/outbox-metrics';
import {
  EXPORT_ATTEMPTS_METRIC,
  SCHEMA_VIOLATIONS_METRIC,
} from '@platform/observability-shared/pipeline-metrics';
import type { AlertRule, Firing, RuleQuestion } from './alert-rule';
import { counterCount, gaugeSeriesOver } from './rule-questions';
import { REPOSITORY_URL } from './slo-alerts';

const PIPELINE_ALERTS_URL = `${REPOSITORY_URL}/product/infrastructure/infra-observability-server/src/pipeline-alerts.ts`;

type PipelineAlert = Pick<
  AlertRule,
  'key' | 'name' | 'severity' | 'owner' | 'summary' | 'investigate' | 'window'
> & {
  readonly metrics: readonly string[];
  readonly firing: AlertRule['firing'];
};

function pipelineRule(alert: PipelineAlert): AlertRule {
  return {
    ...alert,
    covers: [],
    runbook: PIPELINE_ALERTS_URL,
    productionOnly: false,
  };
}

function counted(value: number, fires: boolean): readonly Firing[] {
  return fires ? [{ labels: {}, value }] : [];
}

function countWhen(input: {
  readonly metric: string;
  readonly where?: readonly MetricMatcher[];
  readonly window: string;
  readonly fires: (count: number) => boolean;
}): (question: RuleQuestion) => Promise<readonly Firing[]> {
  return async (question) => {
    const count = await counterCount(question, input);
    return counted(count, input.fires(count));
  };
}

function gaugeAbove(input: {
  readonly metric: string;
  readonly window: string;
  readonly reduce: (series: LabeledSeries) => number | null;
  readonly above: number;
}): (question: RuleQuestion) => Promise<readonly Firing[]> {
  return async (question) =>
    (await gaugeSeriesOver(question, input)).flatMap((series) => {
      const value = input.reduce(series);
      return value !== null && value > input.above
        ? [{ labels: series.labels, value }]
        : [];
    });
}

const timeliness = (outcome: string) => ({
  metric: WEBHOOK_TIMELINESS_METRIC.name,
  where: [is('app.outcome', outcome)],
  window: '6h',
});

async function webhooksMissed(
  question: RuleQuestion
): Promise<readonly Firing[]> {
  const [missed, first] = await Promise.all([
    counterCount(question, timeliness('missed')),
    counterCount(question, timeliness('first')),
  ]);
  return counted(missed, missed >= 3 && first <= 0);
}

async function webhooksLate(
  question: RuleQuestion
): Promise<readonly Firing[]> {
  const [late, first] = await Promise.all([
    counterCount(question, timeliness('late')),
    counterCount(question, timeliness('first')),
  ]);
  return counted(late, late >= 3 && first < late);
}

const ERRORS_LAST_HOUR = 'bun obs last --errors --window 1h --source prod';

export const PIPELINE_ALERTS: readonly AlertRule[] = (
  [
    {
      key: 'outbox-ready-work-aging',
      name: 'Ready outbox work waits beyond its diagnostic budget',
      window: '5m',
      severity: 'ticket',
      owner: 'sync-engine',
      summary:
        'Ready outbox candidates include all consumer classes. Inspect claim locks, transaction spans and drain health; this is not a fleet latency percentile.',
      investigate: 'bun obs slow --source prod --since 1h',
      metrics: [OUTBOX_READY_AGE_METRIC.name],
      firing: gaugeAbove({
        metric: OUTBOX_READY_AGE_METRIC.name,
        window: '5m',
        reduce: maxOf,
        above: 1,
      }),
    },
    {
      key: 'event-export-failures',
      name: 'Reliable event exports repeatedly fail',
      window: '15m',
      severity: 'ticket',
      owner: 'observability',
      summary:
        'Check the telemetry archive settings, archive write responses and pending/exhausted telemetry outbox deliveries. Business operations are committed; preserve event identities when replaying.',
      investigate: ERRORS_LAST_HOUR,
      metrics: [EXPORT_ATTEMPTS_METRIC.name],
      firing: countWhen({
        metric: EXPORT_ATTEMPTS_METRIC.name,
        where: [is('telemetry.outcome', 'failure')],
        window: '15m',
        fires: (count) => count > 10,
      }),
    },
    {
      key: 'schema-rejections',
      name: 'Telemetry contract violations',
      window: '15m',
      severity: 'ticket',
      owner: 'observability',
      summary:
        'Compare the producing release with its registered event contracts. Investigate undeclared event names, required attributes and incompatible schema versions before replaying.',
      investigate: ERRORS_LAST_HOUR,
      metrics: [SCHEMA_VIOLATIONS_METRIC.name],
      firing: countWhen({
        metric: SCHEMA_VIOLATIONS_METRIC.name,
        window: '15m',
        fires: (count) => count > 0,
      }),
    },
    {
      key: 'outbox-exhausted',
      name: 'Outbox deliveries exhausted their retries',
      window: '1h',
      severity: 'ticket',
      owner: 'runtime',
      summary:
        'Background work gave up after its last attempt and is parked, so its effect (a notice, an erasure, a match step) has not happened. Find the consumer and error in the logs; do not edit or delete the parked rows.',
      investigate: ERRORS_LAST_HOUR,
      metrics: [OUTBOX_DELIVERIES_EXHAUSTED_METRIC.name],
      firing: countWhen({
        metric: OUTBOX_DELIVERIES_EXHAUSTED_METRIC.name,
        window: '1h',
        fires: (count) => count > 0,
      }),
    },
    {
      key: 'outbox-drain-failing',
      name: 'Scheduled outbox drain keeps failing',
      window: '15m',
      severity: 'page',
      owner: 'runtime',
      summary:
        'The scheduled drain failed at least three times in fifteen minutes while the schedule still runs, so background work and telemetry export are stalled. Check the drain error, database reachability and the latest deployment.',
      investigate: ERRORS_LAST_HOUR,
      metrics: [OUTBOX_DRAIN_RUNS_METRIC.name],
      firing: countWhen({
        metric: OUTBOX_DRAIN_RUNS_METRIC.name,
        where: [is('app.outcome', 'failure')],
        window: '15m',
        fires: (count) => count >= 3,
      }),
    },
    {
      key: 'billing-callbacks-refused',
      name: 'Billing webhooks are being refused',
      window: '1h',
      severity: 'ticket',
      owner: 'billing',
      summary:
        'At least three provider webhooks in an hour failed their signature check or processing. Subscriptions stay correct because reconciliation rechecks the provider on its own; only the webhook shortcut is lost, so changes show at reconciliation speed. Usually the signing secret no longer matches the endpoint.',
      investigate: ERRORS_LAST_HOUR,
      metrics: [BILLING_CALLBACKS_METRIC.name],
      firing: countWhen({
        metric: BILLING_CALLBACKS_METRIC.name,
        where: [is('app.outcome', 'unverified', 'failed')],
        window: '1h',
        fires: (count) => count >= 3,
      }),
    },
    {
      key: 'billing-webhooks-missed',
      name: 'Billing webhooks are not arriving',
      window: '6h',
      severity: 'ticket',
      owner: 'billing',
      summary:
        'Reconciliation found at least three provider changes in six hours that no webhook delivered, and no webhook brought a change first. The endpoint is likely missing or disabled at the provider. Subscriptions stay correct through reconciliation; this is a latency degradation.',
      investigate: 'bun obs last --errors --window 6h --source prod',
      metrics: [WEBHOOK_TIMELINESS_METRIC.name],
      firing: webhooksMissed,
    },
    {
      key: 'billing-webhooks-late',
      name: 'Billing webhooks arrive after reconciliation',
      window: '6h',
      severity: 'ticket',
      owner: 'billing',
      summary:
        'In the last six hours most provider webhooks arrived after reconciliation had already applied their change. The provider is delivering slowly; nothing is wrong locally and nothing needs repair.',
      investigate: 'bun obs last --window 6h --source prod',
      metrics: [WEBHOOK_TIMELINESS_METRIC.name],
      firing: webhooksLate,
    },
    {
      key: 'billing-recheck-backlog',
      name: 'Subscription reconciliation backlog is growing',
      window: '15m',
      severity: 'ticket',
      owner: 'billing',
      summary:
        'The reconciliation backlog stayed above 25 subscriptions for fifteen minutes, so rounds are not keeping up; each round retries them, and the subscription objectives say whether people are kept waiting too long.',
      investigate: 'bun obs slow --source prod --since 1h',
      metrics: [RECONCILIATION_BACKLOG_METRIC.name],
      firing: gaugeAbove({
        metric: RECONCILIATION_BACKLOG_METRIC.name,
        window: '15m',
        reduce: minOf,
        above: 25,
      }),
    },
    {
      key: 'billing-provider-unavailable',
      name: 'The billing provider is unreachable',
      window: '5m',
      severity: 'ticket',
      owner: 'billing',
      summary:
        'The billing provider has not answered for more than fifteen minutes. Reconciliation keeps retrying and catches up on its own once it answers; people keep the subscription the app last confirmed.',
      investigate: ERRORS_LAST_HOUR,
      metrics: [PROVIDER_UNAVAILABLE_METRIC.name],
      firing: gaugeAbove({
        metric: PROVIDER_UNAVAILABLE_METRIC.name,
        window: '5m',
        reduce: maxOf,
        above: 900,
      }),
    },
  ] satisfies readonly PipelineAlert[]
).map(pipelineRule);
