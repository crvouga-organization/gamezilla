import { describe, expect, test } from 'bun:test';
import type { AlertRule } from '@libs/observability-server-ts/alert-rule';
import {
  isAlertFiring,
  isTopLevelBoolExpr,
} from '@libs/observability-server-ts/alert-samples';
import type { WorkItemsDocument } from '@libs/observability-server-ts/alert-work-items';
import { ciWorkflowAlerts } from '@libs/observability-server-ts/ci-workflow-alerts';
import { ciWorkflowResultRequest } from '@libs/observability-server-ts/ci-workflow-results';
import {
  evaluateAlertGate,
  evaluateAlertRules,
  evaluateLiveObjectives,
  mergeWorkItemsDocuments,
} from '@libs/observability-server-ts/prod-alert-evaluator';
import type { PrometheusClient } from '@pkgs/observability-root-shared-ts/prometheus';

function sampleRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    key: 'rule-1',
    name: 'Example alert',
    expr: 'sum(metric{deployment_environment_name="__ENVIRONMENT__"}) > 0',
    for: '5m',
    severity: 'critical',
    owner: 'runtime',
    slo: '',
    tier: '1',
    route: 'page',
    capability: 'runtime',
    covers: 'a-slo',
    slice_label: '',
    summary: 'Something broke',
    runbook_url: 'https://example.test/runbook',
    investigate_command: 'bun obs errors --since 1h --source prod',
    logs_path: '/logs',
    traces_path: '/traces',
    budget_spent: '',
    burn_threshold: 0,
    budget_expr: '',
    ...overrides,
  };
}

describe('isTopLevelBoolExpr & isAlertFiring', () => {
  test('treats top-level bool comparisons as threshold 1 rather than non-empty vector', () => {
    const certExpr =
      '((min by (job)(probe_ssl_earliest_cert_expiry{job="x"}) - time()) < bool 1209600)';
    expect(isTopLevelBoolExpr(certExpr)).toBe(true);
    expect(isAlertFiring(certExpr, [{ value: 0 }])).toBe(false);
    expect(isAlertFiring(certExpr, [{ value: 1 }])).toBe(true);
  });

  test('does not mistake inner sum_over_time bool clauses for a top-level bool result', () => {
    const burnExpr =
      '((1 - (sum(sum_over_time((probe_duration_seconds <= bool 0.5)[1h:1m])) / sum(count_over_time(probe_duration_seconds[1h:1m])))) / 0.01) >= 3.36 and (sum(count_over_time(probe_duration_seconds[1h:1m])) >= 60)';
    expect(isTopLevelBoolExpr(burnExpr)).toBe(false);
    expect(isAlertFiring(burnExpr, [])).toBe(false);
    expect(isAlertFiring(burnExpr, [{ value: 4 }])).toBe(true);
  });
});

test('evaluateAlertRules filters by scope and production_only and creates WorkItems', async () => {
  const queriesSeen: string[] = [];
  const client: PrometheusClient = {
    instant: (query) =>
      new Promise((resolve) => {
        queriesSeen.push(query);
        if (query.includes('cert')) {
          resolve([{ labels: { job: 'app' }, value: 0 }]);
          return;
        }
        resolve([{ labels: { route: 'sync' }, value: 2 }]);
      }),
    series: () => Promise.resolve([]),
  };
  const rules: readonly AlertRule[] = [
    sampleRule({ key: 'k1', slo: '' }),
    sampleRule({
      key: 'k2',
      slo: 'people-slo',
      expr: 'sum(burn{deployment_environment_name="__ENVIRONMENT__"}) >= 3',
    }),
    sampleRule({
      key: 'k3',
      production_only: true,
      expr: '((min(cert{env="__ENVIRONMENT__"}) - time()) < bool 100)',
    }),
  ];
  const nonBurnDev = await evaluateAlertRules({
    rules,
    client,
    environment: 'dev',
    nowMs: 1_000_000,
    scope: 'non-burn',
  });
  expect(nonBurnDev.map((i) => i.checks[0]?.id)).toEqual(['alert:a-slo:k1']);
  expect(queriesSeen.some((q) => q.includes('burn'))).toBe(false);
  expect(queriesSeen.some((q) => q.includes('cert'))).toBe(false);
  const allPrd = await evaluateAlertRules({
    rules,
    client,
    environment: 'prd',
    nowMs: 1_000_000,
    scope: 'all',
  });
  expect(allPrd.map((i) => i.id)).toEqual(['prd:a-slo', 'prd:people-slo']);
});

test('evaluateAlertRules emits a page WorkItem when Prometheus queries fail', async () => {
  const client: PrometheusClient = {
    instant: () => Promise.reject(new Error('503 backend down')),
    series: () => Promise.resolve([]),
  };
  const items = await evaluateAlertRules({
    rules: [sampleRule()],
    client,
    environment: 'prd',
    nowMs: 1_000_000,
    scope: 'all',
  });
  expect(items).toHaveLength(1);
  expect(items[0]?.id).toBe('prd:alert:prometheus-evaluation-failed');
  expect(items[0]?.checks[0]?.severity).toBe('page');
});

const OPTIONAL_SPEC = {
  path: 'specs/games/sample.openslo.yaml',
  text: `# live
apiVersion: openslo/v1
kind: SLI
metadata:
  name: friends-checks-passing
  displayName: Checks
spec:
  ratioMetric:
    counter: false
    good:
      metricSource: { type: product, spec: { measures: good } }
    total:
      metricSource: { type: product, spec: { measures: total } }
---
apiVersion: openslo/v1
kind: SLO
metadata:
  name: friends-checks-pass
  displayName: Checks pass
  labels:
    tier: "1"
spec:
  service: friends
  indicatorRef: friends-checks-passing
  timeWindow:
    - duration: 7d
      isRolling: true
  budgetingMethod: Timeslices
  objectives:
    - displayName: Every check passes
      target: 1
      timeSliceTarget: 1
      timeSliceWindow: 1h
`,
};

test('evaluateLiveObjectives fails on silent checks across all SLOs', async () => {
  const silentClient: PrometheusClient = {
    instant: () => Promise.resolve([]),
    series: () => Promise.resolve([]),
  };
  const failures = await evaluateLiveObjectives({
    files: [OPTIONAL_SPEC],
    client: silentClient,
    environment: 'prd',
    nowMs: 1_700_000_000_000,
  });
  expect(failures.length).toBeGreaterThan(0);
  expect(failures[0]?.slo).toBe('friends-checks-pass');
});

function sampleBaseWorkItems(): WorkItemsDocument {
  return {
    version: 1,
    generatedAt: '2026-01-01T00:00:00Z',
    environments: ['prd'],
    items: [
      {
        id: 'prd:a-slo',
        environment: 'prd',
        slo: 'a-slo',
        title: 'A',
        specUri: 'specs/a.openslo.yaml',
        whatIsBroken: 'Objective broken',
        owner: 'runtime',
        runbook: null,
        investigate: null,
        checks: [
          {
            id: 'objective:a-slo:all',
            kind: 'objective',
            name: 'all',
            severity: null,
            detail: 'bad',
          },
        ],
        numbers: {
          window: '7d',
          target: 0.999,
          observed: 0.99,
          considered: 100,
          budgetRemaining: 0,
          burnRates: [],
        },
        evidence: {
          command: null,
          status: 'skipped',
          note: null,
          routes: [],
          messages: [],
          traces: [],
          truncated: [],
        },
        inspect: [],
        provesFixed: [],
      },
    ],
  };
}

test('mergeWorkItemsDocuments merges duplicate ids and deduplicates checks by id', () => {
  const base = sampleBaseWorkItems();
  const existingItem = base.items[0];
  if (existingItem === undefined) throw new Error('expected base item');
  const extra = [
    {
      ...existingItem,
      whatIsBroken: 'Alert firing',
      checks: [
        {
          id: 'objective:a-slo:all',
          kind: 'objective' as const,
          name: 'all',
          severity: null,
          detail: 'duplicate',
        },
        {
          id: 'alert:a-slo:k1',
          kind: 'alert' as const,
          name: 'Integrity',
          severity: 'page',
          detail: '1 bad event',
        },
      ],
    },
  ];
  const merged = mergeWorkItemsDocuments(base, extra, '2026-01-01T00:15:00Z');
  expect(merged.items).toHaveLength(1);
  expect(merged.items[0]?.checks.map((c) => c.id)).toEqual([
    'objective:a-slo:all',
    'alert:a-slo:k1',
  ]);
  expect(merged.items[0]?.whatIsBroken).toBe('Objective broken');
});

test('mergeWorkItemsDocuments preserves collected evidence over skipped or unavailable', () => {
  const base = sampleBaseWorkItems();
  const baseItem = base.items[0];
  if (baseItem === undefined) throw new Error('expected base item');
  const collectedEvidence = {
    command: 'bun obs errors --since 1h --source prod --env prd',
    status: 'collected' as const,
    note: null,
    routes: [
      {
        route: 'POST /api/sync',
        traces: 1,
        errorTraces: 1,
        slowestMs: 120,
      },
    ],
    messages: [{ message: 'boom', count: 1 }],
    traces: [
      {
        traceId: 'abc123',
        route: 'POST /api/sync',
        durationMs: 120,
        errorCount: 1,
        startedAt: '2026-01-01T00:00:00Z',
      },
    ],
    truncated: [],
  };
  const upgraded = mergeWorkItemsDocuments(
    base,
    [{ ...baseItem, evidence: collectedEvidence }],
    '2026-01-01T00:15:00Z'
  );
  expect(upgraded.items[0]?.evidence.status).toBe('collected');
  expect(upgraded.items[0]?.evidence.traces).toHaveLength(1);

  const preserved = mergeWorkItemsDocuments(
    upgraded,
    [
      {
        ...baseItem,
        evidence: {
          ...baseItem.evidence,
          status: 'unavailable',
          note: 'later run had no creds',
        },
      },
    ],
    '2026-01-01T00:30:00Z'
  );
  expect(preserved.items[0]?.evidence.status).toBe('collected');
  expect(preserved.items[0]?.evidence.traces).toHaveLength(1);
});

function failedRuns(...workflows: readonly string[]): PrometheusClient {
  return {
    series: () => Promise.resolve([]),
    instant: () =>
      new Promise((resolve) => {
        resolve(
          workflows.map((workflow) => ({
            labels: { app_ci_workflow: workflow },
            value: 0,
          }))
        );
      }),
  };
}

describe('the CI workflow alert inside the run that reports a verdict', () => {
  const gate = (
    client: PrometheusClient,
    judging: 'health' | undefined
  ): ReturnType<typeof evaluateAlertGate> =>
    evaluateAlertGate({
      rules: ciWorkflowAlerts(),
      client,
      environment: 'prd',
      nowMs: 0,
      scope: 'non-burn',
      judging,
    });

  test('still reports its own previous failure without failing on it', async () => {
    const { items, blocking } = await gate(failedRuns('health'), 'health');
    expect(items.map((item) => item.slo)).toEqual([
      'alert:ci-workflow-failing',
    ]);
    expect(blocking).toEqual([]);
  });

  test('fails on another workflow that is failing', async () => {
    const client = failedRuns('health', 'verify-nightly');
    expect((await gate(client, 'health')).blocking).toHaveLength(1);
  });

  test('fails on every firing workflow outside such a run', async () => {
    const client = failedRuns('health');
    expect((await gate(client, undefined)).blocking).toHaveLength(1);
  });
});

test('a CI result series is not split by the commit that ran', () => {
  const request = ciWorkflowResultRequest({
    workflow: 'health',
    passed: true,
    environment: 'prd',
    atMs: 0,
  });
  expect(JSON.stringify(request)).toContain(
    '{"key":"service.version","value":{"stringValue":"main"}}'
  );
});
