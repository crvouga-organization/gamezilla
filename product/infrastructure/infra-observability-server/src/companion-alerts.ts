import { assert } from '@platform/assert-shared/singleton';
import { lastOf } from '@platform/observability-archive-shared/metric-query';
import { alertedObjective } from '@platform/openslo-shared/alert-policy';
import type { OpenSloDoc } from '@platform/openslo-shared/model';
import type { AlertRule, Firing, RuleQuestion } from './alert-rule';
import { ruleKey } from './alert-rule';
import type { SliceCounts } from './indicator-counts';
import { badOf } from './indicator-counts';
import { PROBE_CERT_EXPIRY_METRIC, PROBE_DIMENSION } from './probe-metrics';
import { gaugeSeriesOver, indicatorSlices } from './rule-questions';
import {
  investigationCommand,
  metricBackedSlos,
  metricIndicatorOf,
  REPOSITORY_URL,
  runbookFor,
  tierOf,
  tierSeverity,
} from './slo-alerts';
import type { MetricIndicator } from './slo-indicators';

export function slicesWhere(
  indicator: MetricIndicator,
  window: string,
  fires: (counts: SliceCounts) => number | null
): AlertRule['firing'] {
  return async (question: RuleQuestion): Promise<readonly Firing[]> =>
    (await indicatorSlices(question, indicator, window)).flatMap((counts) => {
      const value = fires(counts);
      return value === null ? [] : [{ labels: counts.labels, value }];
    });
}

export function failureCountRules(
  docs: readonly OpenSloDoc[]
): readonly AlertRule[] {
  return metricBackedSlos(docs).flatMap((slo): AlertRule[] => {
    const indicator = metricIndicatorOf(slo);
    const count = indicator.failureCounts;
    if (count === undefined) return [];
    const name = slo.displayName ?? slo.name;
    return (
      [
        ['push', count.push, false],
        ['page', count.page, true],
      ] as const
    ).map(([level, threshold, critical]) => ({
      key: ruleKey(`failure-count:${slo.name}:${level}`),
      name: `${name}: ${String(threshold)} or more bad in ${count.window} (${critical ? 'page' : 'ticket'})`,
      window: count.window,
      severity: critical ? tierSeverity(tierOf(slo)) : 'ticket',
      owner: indicator.owner,
      covers: [slo.name],
      summary: `${String(threshold)} or more of the events ${name} is judged by were bad in the last ${count.window}. This count alerts independently of traffic volume; a healthy majority cannot hide an individual failure.`,
      runbook: runbookFor(slo.name),
      investigate: investigationCommand({ indicator, lookback: count.window }),
      productionOnly: false,
      metrics: [indicator.metric],
      firing: slicesWhere(indicator, count.window, (counts) =>
        badOf(counts) >= threshold ? badOf(counts) : null
      ),
    }));
  });
}

function remainingBudget(counts: SliceCounts, target: number): number | null {
  if (counts.total <= 0) return null;
  const allowedBadShare = 1 - target;
  assert.positive(allowedBadShare, 'a budget needs a target below 1');
  return 1 - badOf(counts) / counts.total / allowedBadShare;
}

export function budgetSpentRules(
  docs: readonly OpenSloDoc[]
): readonly AlertRule[] {
  return metricBackedSlos(docs).flatMap((slo): AlertRule[] => {
    const indicator = metricIndicatorOf(slo);
    const target = alertedObjective(slo).target;
    if (indicator.evidence !== 'people' || target >= 1) return [];
    const window = slo.timeWindow.duration;
    const name = slo.displayName ?? slo.name;
    return [
      {
        key: ruleKey(`budget-spent:${slo.name}`),
        name: `${name}: error budget spent over ${window}`,
        window,
        severity: 'ticket',
        owner: indicator.owner,
        covers: [slo.name],
        summary: `More of the events ${name} is judged by were bad over the last ${window} than its target allows. This judges the whole window at any volume, so it fires even when too few people used the app for a burn rate to mean anything.`,
        runbook: runbookFor(slo.name),
        investigate: investigationCommand({ indicator, lookback: window }),
        productionOnly: false,
        metrics: [indicator.metric],
        firing: slicesWhere(indicator, window, (counts) => {
          const remaining = remainingBudget(counts, target);
          return remaining !== null && remaining < 0 ? remaining : null;
        }),
      },
    ];
  });
}

const DAY_SECONDS = 86_400;

const CERTIFICATE_LOOKBACK = '2h';

function expiringWithin(days: number): AlertRule['firing'] {
  return async (question) =>
    (
      await gaugeSeriesOver(question, {
        metric: PROBE_CERT_EXPIRY_METRIC.name,
        window: CERTIFICATE_LOOKBACK,
        by: [PROBE_DIMENSION],
      })
    ).flatMap((series) => {
      const expiresAt = lastOf(series);
      if (expiresAt === null) return [];
      const left = expiresAt - question.nowMs / 1000;
      return left < days * DAY_SECONDS
        ? [{ labels: series.labels, value: left }]
        : [];
    });
}

export function certificateRules(): readonly AlertRule[] {
  return (
    [
      [14, 'ticket'],
      [3, 'page'],
    ] as const
  ).map(([days, severity]) => ({
    key: ruleKey(`certificate:${String(days)}d`),
    name: `A certificate people are shown expires within ${String(days)} days`,
    window: CERTIFICATE_LOOKBACK,
    severity,
    owner: 'runtime',
    covers: [],
    summary: `The TLS certificate the outside probes were shown expires within ${String(days)} days. Once it expires nobody can open the app. Certificates are issued by Cloudflare for the edge hosts; check that renewal is not blocked (DNS validation, a paused zone).`,
    runbook: `${REPOSITORY_URL}/product/infrastructure/infra-observability-server/src/companion-alerts.ts`,
    investigate: 'bun obs last --window 1h --source prod',
    productionOnly: false,
    metrics: [PROBE_CERT_EXPIRY_METRIC.name],
    firing: expiringWithin(days),
  }));
}
