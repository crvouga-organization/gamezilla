import { describe, expect, test } from 'bun:test';
import type {
  AlertRule,
  Firing,
} from '@product/infra-observability-server/alert-rule';
import { alertRules } from '@product/infra-observability-server/alert-rules';
import type { WorkItemsDocument } from '@product/infra-observability-server/alert-work-items';
import { ciWorkflowAlerts } from '@product/infra-observability-server/ci-workflow-alerts';
import { ciWorkflowResultRequest } from '@product/infra-observability-server/ci-workflow-results';
import { cachedMetricSource } from '@product/infra-observability-server/metric-cache';
import { parseObjectiveFiles } from '@product/infra-observability-server/objective-files';
import {
  EVALUATION_FAILED_SLO,
  evaluateAlertGate,
  evaluateAlertRules,
  evaluateLiveObjectives,
  mergeWorkItemsDocuments,
} from '@product/infra-observability-server/prod-alert-evaluator';
import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import {
  createArchiveMetricSource,
  staticMetricSource,
} from '@platform/observability-archive-shared/metric-archive';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import { metricsDocumentOf } from '@platform/observability-archive-shared/otlp-metric-points';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { memoryStore } from './memory-archive';
import { counter, DAY, gauge, HOUR, MINUTE } from './metric-fixtures';
import { readRepoFile } from './specs';

const EMPTY = staticMetricSource([]);

function sampleRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    key: 'rule-1',
    name: 'Example alert',
    severity: 'page',
    owner: 'runtime',
    covers: ['a-slo'],
    summary: 'Something broke',
    runbook: 'https://example.test/runbook',
    investigate: 'bun obs errors --since 1h --source prod',
    window: '5m',
    productionOnly: false,
    metrics: ['outbox.drain.runs'],
    firing: async () => [
      { labels: { 'app.http.route_group': 'sync' }, value: 2 },
    ],
    ...overrides,
  };
}

test('evaluateAlertRules skips production-only rules elsewhere and creates work items', async () => {
  const asked: string[] = [];
  const asking =
    (key: string, firings: readonly Firing[]): AlertRule['firing'] =>
    async (question) => {
      asked.push(`${key}@${question.environment}`);
      return firings;
    };
  const rules: readonly AlertRule[] = [
    sampleRule({ key: 'k1', firing: asking('k1', [{ labels: {}, value: 2 }]) }),
    sampleRule({ key: 'k2', covers: [], firing: asking('k2', []) }),
    sampleRule({
      key: 'k3',
      covers: ['b-slo', 'c-slo'],
      productionOnly: true,
      firing: asking('k3', [{ labels: { 'app.probe': 'broker' }, value: 0 }]),
    }),
  ];
  const dev = await evaluateAlertRules({
    rules,
    source: EMPTY,
    environment: 'dev',
    nowMs: 1_000_000,
  });
  expect(dev.map((i) => i.checks[0]?.id)).toEqual(['alert:a-slo:k1']);
  expect(asked).toEqual(['k1@dev', 'k2@dev']);
  const prd = await evaluateAlertRules({
    rules,
    source: EMPTY,
    environment: 'prd',
    nowMs: 1_000_000,
  });
  expect(prd.map((i) => i.id)).toEqual(['prd:a-slo', 'prd:alert:k3']);
  expect(prd[1]?.investigate).toBe(
    'bun obs errors --since 1h --source prod --env prd'
  );
  expect(prd[1]?.whatIsBroken).toContain('{app.probe=broker}=0');
  expect(prd[0]?.numbers.window).toBe('5m');
});

test('evaluateAlertRules emits a page work item when the archive cannot answer', async () => {
  const items = await evaluateAlertRules({
    rules: [
      sampleRule({
        firing: async () => {
          throw new Error('the object store answered 503');
        },
      }),
    ],
    source: EMPTY,
    environment: 'prd',
    nowMs: 1_000_000,
  });
  expect(items).toHaveLength(1);
  expect(items[0]?.id).toBe(`prd:${EVALUATION_FAILED_SLO}`);
  expect(items[0]?.checks[0]?.severity).toBe('page');
  expect(items[0]?.whatIsBroken).toContain(
    'rule-1: the object store answered 503'
  );
});

const OPTIONAL_SPEC = {
  path: 'product/play/specs/sample.openslo.yaml',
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
  const failures = await evaluateLiveObjectives({
    files: [OPTIONAL_SPEC],
    source: EMPTY,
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

function failedRuns(...workflows: readonly string[]): MetricSource {
  return staticMetricSource(
    workflows.flatMap((workflow) =>
      gauge({
        name: 'ci.workflow.result',
        environment: 'prd',
        attributes: { 'app.ci.workflow': workflow },
        points: [{ atMs: -HOUR, value: 0 }],
      })
    )
  );
}

describe('the CI workflow alert inside the run that reports a verdict', () => {
  const gate = (
    source: MetricSource,
    judging: 'health' | undefined
  ): ReturnType<typeof evaluateAlertGate> =>
    evaluateAlertGate({
      rules: ciWorkflowAlerts(),
      source,
      environment: 'prd',
      nowMs: 0,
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
    const source = failedRuns('health', 'verify-nightly');
    expect((await gate(source, 'health')).blocking).toHaveLength(1);
  });

  test('fails on every firing workflow outside such a run', async () => {
    expect((await gate(failedRuns('health'), undefined)).blocking).toHaveLength(
      1
    );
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

const ARCHIVE_NOW = Date.UTC(2026, 11, 20, 12, 7);
const ARCHIVE_ENV = 'prd';
const files = [
  {
    path: 'product/app-shell/specs/background-work.openslo.yaml',
    text: readRepoFile('product/app-shell/specs/background-work.openslo.yaml'),
  },
];

async function archived(points: readonly MetricPoint[]) {
  const store = memoryStore();
  const byHour = new Map<number, MetricPoint[]>();
  for (const point of points) {
    const hour = Math.floor(point.atMs / HOUR);
    byHour.set(hour, [...(byHour.get(hour) ?? []), point]);
  }
  for (const [hour, inHour] of byHour) {
    await writeTelemetryDocument(store, {
      environment: ARCHIVE_ENV,
      signal: 'metrics',
      atMs: hour * HOUR + 1,
      id: `hour-${String(hour)}`,
      body: new TextEncoder().encode(JSON.stringify(metricsDocumentOf(inHour))),
    });
  }
  return store;
}

const drains = (failurePerMinute: number) => [
  ...counter({
    name: 'outbox.drain.runs',
    environment: ARCHIVE_ENV,
    attributes: { 'app.outcome': 'success' },
    perSecond: 1 / 60,
    range: {
      fromMs: ARCHIVE_NOW - 8 * DAY,
      toMs: ARCHIVE_NOW,
      stepMs: 5 * MINUTE,
    },
  }),
  ...counter({
    name: 'outbox.drain.runs',
    environment: ARCHIVE_ENV,
    attributes: { 'app.outcome': 'failure' },
    perSecond: failurePerMinute / 60,
    range: {
      fromMs: ARCHIVE_NOW - 2 * HOUR,
      toMs: ARCHIVE_NOW,
      stepMs: 5 * MINUTE,
    },
  }),
];
const DRAIN_SLO = 'background-work-gets-done';

async function evaluate(points: readonly MetricPoint[]) {
  const store = await archived(points);
  const source = cachedMetricSource(
    createArchiveMetricSource({
      store,
      environment: ARCHIVE_ENV,
      now: () => ARCHIVE_NOW,
      compact: true,
    })
  );
  const docs = parseObjectiveFiles(files).map((file) => file.doc);
  const failures = await evaluateLiveObjectives({
    files,
    source,
    environment: ARCHIVE_ENV,
    nowMs: ARCHIVE_NOW,
  });
  const gate = await evaluateAlertGate({
    rules: alertRules(docs),
    source,
    environment: ARCHIVE_ENV,
    nowMs: ARCHIVE_NOW,
  });
  return { failures, gate, store };
}

describe('the evaluator over the telemetry archive', () => {
  test('keeps a healthy background quiet, notices the evidence that never came, and writes the hourly rollups it read', async () => {
    const { failures, gate, store } = await evaluate(drains(0));
    expect(
      failures.filter((f) => f.slo === DRAIN_SLO).map((f) => f.detail)
    ).toEqual([]);
    expect(
      failures
        .filter((f) => f.slo !== DRAIN_SLO)
        .every((f) => f.noEvidence === true || f.detail.includes('no evidence'))
    ).toBe(true);
    const titles = gate.items.map((item) => item.title);
    expect(
      titles.every((title) => title.startsWith('Evidence quiet for '))
    ).toBe(true);
    expect(
      titles.some((title) => title.includes('scheduled background work'))
    ).toBe(false);
    expect(titles).toContain(
      "Evidence quiet for 2h: The outside probes' quarter-hourly check of the live-updates broker"
    );
    expect(
      (await store.listKeys('telemetry/prd/metrics-hourly/')).length
    ).toBeGreaterThan(0);
  });

  test('pages when the scheduled drain keeps failing, and breaks its objective', async () => {
    const { failures, gate } = await evaluate(drains(1));
    expect(gate.items.map((item) => item.slo)).toContain(
      'alert:outbox-drain-failing'
    );
    expect(gate.blocking.length).toBeGreaterThan(0);
    expect(failures.map((f) => f.slo)).toContain(DRAIN_SLO);
  });
});
