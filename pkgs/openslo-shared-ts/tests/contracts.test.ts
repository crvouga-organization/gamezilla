import { describe, expect, test } from 'bun:test';
import { renderAlertDocuments } from '@pkgs/openslo-shared-ts/alert-yaml';
import { bundleFor, measureAlerts } from '@pkgs/openslo-shared-ts/check-alerts';
import type {
  AlertCondition,
  AlertNotificationTarget,
  AlertPolicy,
  OpenSloDoc,
  Slo,
} from '@pkgs/openslo-shared-ts/model';
import { checkAlertReferences } from '@pkgs/openslo-shared-ts/parse-alert-refs';
import type { ObjectivesBinding } from '@pkgs/openslo-shared-ts/registry';
import { objective, slo } from './objectives';

const BASE_WINDOW = { duration: '1d', isRolling: true, calendar: null };

function makeCondition(
  overrides: Partial<AlertCondition> = {}
): AlertCondition {
  return {
    name: 'cond-fast',
    displayName: 'Fast Burn',
    description: 'Rapid burn rate alert',
    severity: 'page',
    op: 'gt',
    threshold: 14.4,
    lookbackWindow: '1h',
    alertAfter: '5m',
    ...overrides,
  };
}

function makeTarget(
  overrides: Partial<AlertNotificationTarget> = {}
): AlertNotificationTarget {
  return {
    name: 'pager-primary',
    displayName: 'Primary Pager',
    description: 'Pages on-call engineer',
    target: 'pagerduty',
    ...overrides,
  };
}

function makePolicy(overrides: Partial<AlertPolicy> = {}): AlertPolicy {
  return {
    name: 'policy-fast',
    displayName: 'Fast Policy',
    description: 'High burn alert policy',
    alertWhenNoData: false,
    alertWhenResolved: true,
    alertWhenBreaching: true,
    conditions: ['cond-fast'],
    notificationTargets: ['pager-primary'],
    labels: { env: ['prod'], team: ['core', 'infra'] },
    ...overrides,
  };
}

function makeSlo(overrides: Partial<Slo> = {}): Slo {
  const base = slo({
    name: 'api-availability',
    indicator: 'api-sli',
    window: BASE_WINDOW,
    objectives: [objective({ displayName: 'avail', target: 0.999 })],
  });
  return { ...base, ...overrides };
}

function makeRespond() {
  return {
    owner: 'api',
    runbook: 'https://example.test/rb',
    command: 'bun obs',
  };
}

describe('checkAlertReferences', () => {
  test('reports missing refs and oversized lookback or alertAfter', () => {
    const badCondition = makeCondition({
      name: 'cond-bad',
      lookbackWindow: '2d',
      alertAfter: '3d',
    });
    const policy = makePolicy({
      name: 'policy-broken',
      conditions: ['cond-bad', 'cond-missing'],
      notificationTargets: ['target-missing'],
    });
    const doc: OpenSloDoc = {
      slis: [],
      slos: [makeSlo({ alertPolicies: ['policy-broken', 'policy-missing'] })],
      alertConditions: [badCondition],
      alertPolicies: [policy],
      alertNotificationTargets: [],
    };
    const issues: string[] = [];
    checkAlertReferences(issues, doc);
    expect(issues.some((i) => i.includes('conditionRef "cond-missing"'))).toBe(
      true
    );
    expect(issues.some((i) => i.includes('targetRef "target-missing"'))).toBe(
      true
    );
    expect(
      issues.some((i) => i.includes('alertPolicyRef "policy-missing"'))
    ).toBe(true);
    expect(issues.some((i) => i.includes('lookbackWindow 2d is longer'))).toBe(
      true
    );
    expect(issues.some((i) => i.includes('alertAfter 3d is longer'))).toBe(
      true
    );
  });

  test('accepts valid references with null alertAfter', () => {
    const doc: OpenSloDoc = {
      slis: [],
      slos: [makeSlo({ alertPolicies: ['policy-fast'] })],
      alertConditions: [makeCondition({ alertAfter: null })],
      alertPolicies: [makePolicy()],
      alertNotificationTargets: [makeTarget()],
    };
    const issues: string[] = [];
    checkAlertReferences(issues, doc);
    expect(issues).toEqual([]);
  });
});

test('renderAlertDocuments renders targets, conditions, annotations and multi-value labels', () => {
  const yaml = renderAlertDocuments({
    targets: [makeTarget()],
    conditions: [makeCondition(), makeCondition({ name: 'cond-short' })],
    policies: [makePolicy({ conditions: ['cond-fast', 'cond-short'] })],
  });
  expect(yaml).toContain('kind: AlertNotificationTarget');
  expect(yaml).toContain('kind: AlertCondition');
  expect(yaml).toContain('kind: AlertPolicy');
  expect(yaml).toContain('alertAfter: "5m"');
  expect(yaml).toContain('annotations:');
  expect(yaml).toContain('      - core');
  expect(yaml).toContain('      - infra');
});

test('bundleFor selects explicit SLO alertPolicies from document', () => {
  const targetSlo = makeSlo({ alertPolicies: ['policy-fast'] });
  const doc: OpenSloDoc = {
    slis: [],
    slos: [targetSlo],
    alertConditions: [makeCondition(), makeCondition({ name: 'cond-unused' })],
    alertPolicies: [makePolicy(), makePolicy({ name: 'policy-unused' })],
    alertNotificationTargets: [makeTarget()],
  };
  const selected = bundleFor(doc, targetSlo);
  expect(selected.policies.map((p) => p.name)).toEqual(['policy-fast']);
  expect(selected.conditions.map((c) => c.name)).toEqual(['cond-fast']);
});

test('measureAlerts handles missing alerting, multi-objective SLO, missing clock and sample errors', async () => {
  const oneSlo = makeSlo({ alertPolicies: ['policy-fast'] });
  const doc: OpenSloDoc = {
    slis: [],
    slos: [oneSlo],
    alertConditions: [makeCondition()],
    alertPolicies: [makePolicy()],
    alertNotificationTargets: [makeTarget()],
  };
  const noAlerting: ObjectivesBinding = { spec: 'api', measure: {} };
  expect(
    await measureAlerts({ doc, slo: oneSlo, binding: noAlerting })
  ).toEqual([]);

  const alerting = { minimumEventsPerHour: () => 10, respond: makeRespond };
  const twoObjSlo = makeSlo({
    alertPolicies: ['policy-fast'],
    objectives: [
      objective({ displayName: 'a', target: 0.99 }),
      objective({ displayName: 'b', target: 0.999 }),
    ],
  });
  const multiRes = await measureAlerts({
    doc,
    slo: twoObjSlo,
    binding: { spec: 'api', nowMs: () => 10_000, measure: {}, alerting },
  });
  expect(multiRes.every((r) => !r.ok)).toBe(true);

  const noClockRes = await measureAlerts({
    doc,
    slo: oneSlo,
    binding: { spec: 'api', measure: {}, alerting },
  });
  expect(noClockRes.every((r) => !r.ok)).toBe(true);

  const sampleRes = await measureAlerts({
    doc,
    slo: oneSlo,
    binding: {
      spec: 'api',
      nowMs: () => Date.UTC(2026, 9, 1, 12),
      measure: {
        'api-sli': () =>
          new Promise((resolve) => {
            resolve({
              kind: 'samples',
              samples: [{ atMs: Date.UTC(2026, 9, 1, 11), value: 12 }],
            });
          }),
      },
      alerting,
    },
  });
  expect(sampleRes.every((r) => !r.ok)).toBe(true);
});

test('measureAlerts evaluates events measurements within window bounds', async () => {
  const now = Date.UTC(2026, 9, 1, 12);
  const oneSlo = makeSlo({ alertPolicies: ['policy-fast'] });
  const doc: OpenSloDoc = {
    slis: [],
    slos: [oneSlo],
    alertConditions: [makeCondition()],
    alertPolicies: [makePolicy()],
    alertNotificationTargets: [makeTarget()],
  };
  const events = Array.from({ length: 20 }, (_, i) => ({
    atMs: now - (i + 1) * 60_000,
    good: true,
  }));
  const results = await measureAlerts({
    doc,
    slo: oneSlo,
    binding: {
      spec: 'api',
      nowMs: () => now,
      measure: {
        'api-sli': () => Promise.resolve({ kind: 'events', events }),
      },
      alerting: { minimumEventsPerHour: () => 5, respond: makeRespond },
    },
  });
  expect(results).toHaveLength(1);
  expect(results[0]?.ok).toBe(true);
});
