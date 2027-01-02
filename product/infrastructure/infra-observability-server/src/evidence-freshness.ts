import { is } from '@platform/observability-archive-shared/metric-selector';
import {
  RECONCILIATION_OLDEST_AGE_METRIC,
  RECONCILIATION_ROUNDS_METRIC,
  RECONCILIATION_SCAN_AGE_METRIC,
} from '@platform/observability-shared/billing-metrics';
import {
  OUTBOX_DRAIN_RUNS_METRIC,
  OUTBOX_READY_AGE_METRIC,
} from '@platform/observability-shared/outbox-metrics';
import type { OpenSloDoc } from '@platform/openslo-shared/model';
import { technicalName } from '@product/product-identity-shared/technical-names';
import type { AlertRule, Firing, RuleQuestion } from './alert-rule';
import { ruleKey } from './alert-rule';
import {
  PROBE_DIMENSION,
  PROBE_DURATION_METRIC,
  PROBE_SUCCESS_METRIC,
} from './probe-metrics';
import { slicesSeen } from './rule-questions';
import {
  metricBackedSlos,
  metricIndicatorOf,
  REPOSITORY_URL,
} from './slo-alerts';
import type { Matcher, MetricIndicator } from './slo-indicators';
import {
  COST_EFFICIENCY_CHECK,
  DATABASE_HYGIENE_CHECK,
  DATABASE_PERFORMANCE_CHECK,
  metricIndicators,
} from './slo-indicators';
import {
  RESTORE_DRILL_CHECK,
  SYNTHETIC_CHECK_DIMENSION,
  SYNTHETIC_CHECK_METRIC,
  SYNTHETIC_CHECKS,
} from './synthetic-checks';

const SEEN_WITHIN = '3d';

const RUNBOOK = `${REPOSITORY_URL}/product/infrastructure/infra-observability-server/src/evidence-freshness.ts`;

export type EvidenceSource = {
  readonly key: string;
  readonly what: string;
  readonly metric: string;
  readonly alsoWrites: readonly string[];
  readonly scope: readonly Matcher[];
  readonly sliceBy: string | null;
  readonly seenWithin?: string;
  readonly push: string;
  readonly page: string;
  readonly owner: string;
  readonly firstLook: string;
  readonly investigate: string;
};

const probes = (...values: string[]): readonly Matcher[] => [
  is(PROBE_DIMENSION, ...values),
];

export const EVIDENCE_SOURCES: readonly EvidenceSource[] = [
  {
    key: 'health-checks',
    what: "The Verify Live Journeys workflow's checks of every live feature",
    metric: SYNTHETIC_CHECK_METRIC.name,
    alsoWrites: [],
    scope: [is(SYNTHETIC_CHECK_DIMENSION, ...SYNTHETIC_CHECKS)],
    sliceBy: SYNTHETIC_CHECK_DIMENSION,
    push: '4h',
    page: '8h',
    owner: 'runtime',
    firstLook:
      "the Verify Live Journeys workflow's latest runs on main (`gh run list --workflow verify-live-journeys.yml --branch main`): an Actions budget, a disabled schedule, or a run that never reached its record step",
    investigate: 'bun obs last --window 12h --source prod',
  },
  {
    key: 'health-objectives',
    what: "The Health workflow's checks of database hygiene and cost efficiency",
    metric: SYNTHETIC_CHECK_METRIC.name,
    alsoWrites: [],
    scope: [
      is(
        SYNTHETIC_CHECK_DIMENSION,
        DATABASE_HYGIENE_CHECK,
        COST_EFFICIENCY_CHECK
      ),
    ],
    sliceBy: SYNTHETIC_CHECK_DIMENSION,
    push: '8h',
    page: '16h',
    owner: 'runtime',
    firstLook:
      "the Health workflow's latest runs on main (`gh run list --workflow verify-health.yml --branch main`): an Actions budget, a disabled schedule, or a run that never reached its record step",
    investigate: 'bun obs last --window 1d --source prod',
  },
  {
    key: 'database-performance',
    what: "The Availability workflow's hourly check that database queries answer quickly",
    metric: SYNTHETIC_CHECK_METRIC.name,
    alsoWrites: [],
    scope: [is(SYNTHETIC_CHECK_DIMENSION, DATABASE_PERFORMANCE_CHECK)],
    sliceBy: SYNTHETIC_CHECK_DIMENSION,
    push: '2h',
    page: '4h',
    owner: 'runtime',
    firstLook:
      "the Availability workflow's latest `monitors:database-performance` runs on main (`gh run list --workflow verify-availability.yml --branch main`): a disabled schedule, or a run that never reached its record step",
    investigate: 'bun obs last --window 2h --source prod',
  },
  {
    key: 'restore-drills',
    what: "The Infra workflow's twice-weekly drill that brings the latest copy of the data back",
    metric: SYNTHETIC_CHECK_METRIC.name,
    alsoWrites: [],
    scope: [is(SYNTHETIC_CHECK_DIMENSION, RESTORE_DRILL_CHECK)],
    sliceBy: null,
    seenWithin: '14d',
    push: '5d',
    page: '8d',
    owner: 'runtime',
    firstLook:
      "the Infra workflow's latest `infra-restore-drill` runs on main (`gh run list --workflow deploy-infrastructure.yml --branch main`): a disabled schedule, a PlanetScale token without restore access, or a drill that never reached its record step",
    investigate: 'bun obs last --window 8d --source prod',
  },
  {
    key: 'opening-probes',
    what: "The outside probes' quarter-hourly checks of the app shell and API",
    metric: PROBE_SUCCESS_METRIC.name,
    alsoWrites: [PROBE_DURATION_METRIC.name],
    scope: probes('app-shell', 'api-ready'),
    sliceBy: PROBE_DIMENSION,
    push: '1h',
    page: '2h',
    owner: 'runtime',
    firstLook:
      "the Availability workflow's outside-probes step on main (`gh run list --workflow verify-availability.yml --branch main`): a disabled schedule, missing S3_* settings, or a run that never reached the step",
    investigate: 'bun obs last --window 2h --source prod',
  },
  {
    key: 'broker-probe',
    what: "The outside probes' quarter-hourly check of the live-updates broker",
    metric: PROBE_SUCCESS_METRIC.name,
    alsoWrites: [],
    scope: probes('broker'),
    sliceBy: null,
    push: '1h',
    page: '2h',
    owner: 'runtime',
    firstLook:
      "the Availability workflow's outside-probes step on main (`gh run list --workflow verify-availability.yml --branch main`) and whether the broker check is still among the probes",
    investigate: 'bun obs last --window 2h --source prod',
  },
  {
    key: 'background-drain',
    what: "The server's scheduled background work (the outbox drain, every minute)",
    metric: OUTBOX_DRAIN_RUNS_METRIC.name,
    alsoWrites: [OUTBOX_READY_AGE_METRIC.name],
    scope: [],
    sliceBy: null,
    push: '10m',
    page: '20m',
    owner: 'runtime',
    firstLook:
      "the Worker's cron trigger and its recent invocations in Cloudflare, then whether telemetry export works at all (OBSERVABILITY_ENABLED, the telemetry archive's S3_* settings)",
    investigate: `bun obs platform --service ${technicalName(['production'])} --window 1h`,
  },
  {
    key: 'subscription-rechecks',
    what: "The server's rounds that recheck subscriptions against the payment provider",
    metric: RECONCILIATION_ROUNDS_METRIC.name,
    alsoWrites: [
      RECONCILIATION_OLDEST_AGE_METRIC.name,
      RECONCILIATION_SCAN_AGE_METRIC.name,
    ],
    scope: [],
    sliceBy: null,
    push: '30m',
    page: '2h',
    owner: 'billing',
    firstLook:
      "the Worker's cron trigger, then the `billing reconciliation` logs: with no rounds, a subscription the payment provider changed is only reflected if its webhook arrives",
    investigate: 'bun obs last --errors --window 2h --source prod',
  },
];

export function quietSlices(
  source: EvidenceSource,
  window: string
): (question: RuleQuestion) => Promise<readonly Firing[]> {
  const ask = (question: RuleQuestion, over: string) =>
    slicesSeen(question, {
      metric: source.metric,
      where: source.scope,
      window: over,
      by: source.sliceBy,
    });
  return async (question) => {
    const recent = await ask(question, window);
    const nothing: readonly Firing[] =
      recent.size === 0 ? [{ labels: {}, value: 0 }] : [];
    const by = source.sliceBy;
    if (by === null) return nothing;
    const earlier = await ask(question, source.seenWithin ?? SEEN_WITHIN);
    return [
      ...[...earlier]
        .filter((slice) => slice !== '' && !recent.has(slice))
        .sort()
        .map((slice) => ({ labels: { [by]: slice }, value: 0 })),
      ...nothing,
    ];
  };
}

function sourceCovers(
  source: EvidenceSource,
  indicator: MetricIndicator
): boolean {
  if (![source.metric, ...source.alsoWrites].includes(indicator.metric))
    return false;
  return source.scope.every((limit) => {
    const wanted = indicator.scope.find(
      (m) => m.key === limit.key && m.op === 'is'
    );
    if (wanted === undefined) return false;
    return limit.op === 'is'
      ? wanted.values.every((value) => limit.values.includes(value))
      : wanted.values.every((value) => !limit.values.includes(value));
  });
}

export function freshnessIssues(): readonly string[] {
  const issues: string[] = [];
  for (const indicator of metricIndicators()) {
    const covered = EVIDENCE_SOURCES.some((source) =>
      sourceCovers(source, indicator)
    );
    if (indicator.evidence === 'schedule' && !covered) {
      issues.push(
        `${indicator.sli}: its evidence is scheduled but no source in EVIDENCE_SOURCES (product/infrastructure/infra-observability-server/src/evidence-freshness.ts) alerts when it stops`
      );
    }
    if (indicator.evidence === 'people' && covered) {
      issues.push(
        `${indicator.sli}: its evidence comes from people, whose silence is expected, yet an evidence source watches it for silence`
      );
    }
  }
  return issues;
}

export function evidenceFreshnessRules(
  docs: readonly OpenSloDoc[]
): readonly AlertRule[] {
  return EVIDENCE_SOURCES.flatMap((source): AlertRule[] => {
    const covers = metricBackedSlos(docs)
      .filter((slo) => sourceCovers(source, metricIndicatorOf(slo)))
      .map((slo) => slo.name);
    return (
      [
        [source.push, false],
        [source.page, true],
      ] as const
    ).map(([window, critical]) => ({
      key: ruleKey(
        `evidence-quiet:${source.key}:${critical ? 'critical' : 'warning'}`
      ),
      name: `Evidence quiet for ${window}: ${source.what}`,
      window,
      severity: critical ? 'page' : 'ticket',
      owner: source.owner,
      covers,
      summary: `${source.what}: nothing reported in production for ${window}, so ${covers.length === 0 ? 'the objectives they feed are' : `${covers.join(', ')} are`} no longer judged: the app may be failing with no alert. Check ${source.firstLook}.`,
      runbook: RUNBOOK,
      investigate: source.investigate,
      productionOnly: true,
      metrics: [source.metric],
      firing: quietSlices(source, window),
    }));
  });
}
