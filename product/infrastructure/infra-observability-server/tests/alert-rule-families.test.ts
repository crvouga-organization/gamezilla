import { describe, expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import type { AlertRule } from '@product/infra-observability-server/alert-rule';
import { ciWorkflowAlerts } from '@product/infra-observability-server/ci-workflow-alerts';
import {
  budgetSpentRules,
  certificateRules,
  failureCountRules,
} from '@product/infra-observability-server/companion-alerts';
import { integrityRules } from '@product/infra-observability-server/integrity-alerts';
import { PIPELINE_ALERTS } from '@product/infra-observability-server/pipeline-alerts';
import {
  counter,
  DAY,
  gauge,
  HOUR,
  httpTraffic,
  MINUTE,
} from './metric-fixtures';
import { objectiveFiles } from './specs';

const NOW = Date.UTC(2026, 11, 20, 12);
const ENV = 'prd';
const DOCS = objectiveFiles().map((file) => file.doc);

function firing(rule: AlertRule | undefined, points: readonly MetricPoint[]) {
  if (rule === undefined) throw new Error('no such rule');
  return rule.firing({
    source: staticMetricSource(points),
    environment: ENV,
    nowMs: NOW,
  });
}

const pipeline = (key: string) => PIPELINE_ALERTS.find((r) => r.key === key);

describe('the pipeline alerts', () => {
  const drains = (outcome: string, perMinute: number, environment = ENV) =>
    counter({
      name: 'outbox.drain.runs',
      environment,
      attributes: { 'app.outcome': outcome },
      perSecond: perMinute / 60,
      range: { fromMs: NOW - HOUR, toMs: NOW },
    });

  test('page when the drain keeps failing, not when it fails once or elsewhere', async () => {
    const rule = pipeline('outbox-drain-failing');
    expect(rule?.severity).toBe('page');
    const fired = await firing(rule, drains('failure', 1));
    expect(fired).toHaveLength(1);
    expect(fired[0]?.value).toBeCloseTo(15, 6);
    expect(await firing(rule, drains('failure', 0.1))).toEqual([]);
    expect(await firing(rule, drains('failure', 1, 'dev'))).toEqual([]);
    expect(await firing(rule, drains('success', 1))).toEqual([]);
  });

  test('ticket when any delivery exhausts its retries', async () => {
    const exhausted = (perSecond: number) =>
      counter({
        name: 'outbox.deliveries.exhausted',
        environment: ENV,
        perSecond,
        range: { fromMs: NOW - 30 * MINUTE, toMs: NOW },
      });
    expect(
      await firing(pipeline('outbox-exhausted'), exhausted(0.001))
    ).toHaveLength(1);
    expect(await firing(pipeline('outbox-exhausted'), exhausted(0))).toEqual(
      []
    );
  });

  test('read a gauge over its window, series by series', async () => {
    const backlog = (values: readonly number[]) =>
      gauge({
        name: 'billing.reconciliation.backlog',
        environment: ENV,
        points: values.map((value, i) => ({ atMs: NOW - i * MINUTE, value })),
      });
    const rule = pipeline('billing-recheck-backlog');
    expect(await firing(rule, backlog([30, 40, 26, 50]))).toEqual([
      {
        labels: { 'deployment.environment.name': ENV },
        value: 26,
      },
    ]);
    expect(await firing(rule, backlog([30, 40, 20, 50]))).toEqual([]);
    const aging = gauge({
      name: 'outbox.ready.age',
      environment: ENV,
      points: [{ atMs: NOW - MINUTE, value: 4 }],
    });
    expect(
      await firing(pipeline('outbox-ready-work-aging'), aging)
    ).toHaveLength(1);
  });
});

describe('the CI workflow alert', () => {
  const results = (workflow: string, values: readonly number[]) =>
    gauge({
      name: 'ci.workflow.result',
      environment: ENV,
      attributes: { 'app.ci.workflow': workflow, 'service.version': 'main' },
      points: values.map((value, i) => ({
        atMs: NOW - (values.length - i) * 6 * HOUR,
        value,
      })),
    });
  const [rule] = ciWorkflowAlerts();

  test('fires for the workflow whose latest run on main failed', async () => {
    expect(
      await firing(rule, [
        ...results('health', [1, 1, 0]),
        ...results('verify-nightly', [0, 1]),
      ])
    ).toEqual([{ labels: { 'app.ci.workflow': 'health' }, value: 0 }]);
  });

  test('stays quiet once the next run passes, or with no run in 26 hours', async () => {
    expect(await firing(rule, results('health', [0, 1]))).toEqual([]);
    const stale = gauge({
      name: 'ci.workflow.result',
      environment: ENV,
      attributes: { 'app.ci.workflow': 'health' },
      points: [{ atMs: NOW - 2 * DAY, value: 0 }],
    });
    expect(await firing(rule, stale)).toEqual([]);
  });
});

describe('the objective companion rules', () => {
  const sync = (statusClass: string, perSecond: number, minutes = 60) =>
    httpTraffic(
      ENV,
      [{ group: 'sync', statusClass, perSecond, seconds: 0.08 }],
      { fromMs: NOW - minutes * MINUTE, toMs: NOW }
    );
  const counting = (level: 'ticket' | 'page') =>
    failureCountRules(DOCS).find(
      (r) =>
        r.covers.includes('the-app-serves-people') &&
        r.name.endsWith(`(${level})`)
    );

  test('count bad events slice by slice, whatever the healthy majority', async () => {
    const points = [...sync('2xx', 100), ...sync('5xx', 1 / 60)];
    expect(await firing(counting('ticket'), points)).toEqual([
      { labels: { 'app.http.route_group': 'sync' }, value: 5 },
    ]);
    expect(await firing(counting('page'), points)).toHaveLength(1);
    expect(await firing(counting('ticket'), sync('2xx', 100))).toEqual([]);
  });

  test('ticket once the window has spent its whole error budget', async () => {
    const rule = budgetSpentRules(DOCS).find((r) =>
      r.covers.includes('the-app-serves-people')
    );
    const week = (statusClass: string, perSecond: number) =>
      httpTraffic(
        ENV,
        [{ group: 'sync', statusClass, perSecond, seconds: 0.08 }],
        { fromMs: NOW - 8 * DAY, toMs: NOW, stepMs: HOUR }
      );
    expect(
      await firing(rule, [...week('2xx', 1), ...week('5xx', 0.1)])
    ).toHaveLength(1);
    expect(await firing(rule, week('2xx', 1))).toEqual([]);
    expect(await firing(rule, [])).toEqual([]);
  });

  test('page on a single bad check of a zero-tolerance promise', async () => {
    const rule = integrityRules(DOCS).find((r) =>
      r.covers.includes('people-can-sign-in')
    );
    const check = (value: number) =>
      gauge({
        name: 'synthetic.check.result',
        environment: ENV,
        attributes: { 'app.synthetic.check': 'auth.sign-in' },
        points: [{ atMs: NOW - MINUTE, value }],
      });
    expect(await firing(rule, check(0))).toEqual([
      { labels: { 'app.synthetic.check': 'auth.sign-in' }, value: 1 },
    ]);
    expect(await firing(rule, check(1))).toEqual([]);
  });
});

describe('the certificate rules', () => {
  const expiry = (daysLeft: number) =>
    gauge({
      name: 'synthetic.probe.certificate.expiry',
      environment: ENV,
      attributes: { 'app.probe': 'app-shell' },
      points: [
        { atMs: NOW - 10 * MINUTE, value: NOW / 1000 + daysLeft * 86_400 },
      ],
    });
  const [ticket, page] = certificateRules();

  test('ticket two weeks ahead and page three days ahead', async () => {
    expect(await firing(ticket, expiry(10))).toHaveLength(1);
    expect(await firing(page, expiry(10))).toEqual([]);
    expect(await firing(page, expiry(2))).toEqual([
      { labels: { 'app.probe': 'app-shell' }, value: 2 * 86_400 },
    ]);
    expect(await firing(ticket, expiry(30))).toEqual([]);
  });

  test('never fire when no probe could read the certificate', async () => {
    expect(await firing(ticket, [])).toEqual([]);
    expect(await firing(page, [])).toEqual([]);
  });
});
