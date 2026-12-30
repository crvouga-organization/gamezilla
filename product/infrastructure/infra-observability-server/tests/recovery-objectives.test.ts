import { describe, expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import type {
  GaugePoint,
  MetricPoint,
} from '@platform/observability-archive-shared/otlp-metric-points';
import { checkObjectiveSpec } from '@platform/openslo-shared/check';
import { measureAlerts } from '@platform/openslo-shared/check-alerts';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import { evidenceFreshnessRules } from '@product/infra-observability-server/evidence-freshness';
import { PIPELINE_ALERTS } from '@product/infra-observability-server/pipeline-alerts';
import { alertingBinding } from '@product/infra-observability-server/slo-alerts';
import { metricMeasures } from '@product/infra-observability-server/slo-live';
import { counter, gauge } from './metric-fixtures';
import { objectiveFiles, readRepoFile } from './specs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const WEEK = 7 * 24 * HOUR;
const WEEK_MINUTES = WEEK / MINUTE;
const START = Date.UTC(2026, 10, 1);
const ENV = 'prd';

const RECOVERY = readRepoFile(
  'product/billing/specs/subscription-recovery.openslo.yaml'
);
const BACKGROUND = readRepoFile(
  'product/app-shell/specs/background-work.openslo.yaml'
);

const GAUGE_SLIS = [
  'minutes-without-subscription-changes-over-15m',
  'minutes-within-half-an-hour-of-a-full-recheck',
];
const ROUNDS_SLI = 'subscription-rechecks-finishing';

type Outage = { readonly fromMs: number; readonly toMs: number };

function minuteGauge(input: {
  readonly name: string;
  readonly untilMs: number;
  readonly healthy: number;
  readonly outage?: Outage;
}): readonly GaugePoint[] {
  const points: { atMs: number; value: number }[] = [];
  for (let minute = 0; minute <= WEEK_MINUTES; minute++) {
    const atMs = input.untilMs - WEEK + minute * MINUTE;
    const { outage } = input;
    const stalled =
      outage !== undefined && atMs >= outage.fromMs && atMs < outage.toMs;
    points.push({
      atMs,
      value: stalled
        ? (atMs - (outage?.fromMs ?? atMs)) / 1000 + input.healthy
        : input.healthy,
    });
  }
  return gauge({ name: input.name, environment: ENV, points });
}

function recoverySamples(
  untilMs: number,
  outage?: Outage
): readonly MetricPoint[] {
  return [
    ...minuteGauge({
      name: 'billing.reconciliation.oldest.age',
      untilMs,
      healthy: 0,
      ...(outage === undefined ? {} : { outage }),
    }),
    ...minuteGauge({
      name: 'billing.reconciliation.scan.age',
      untilMs,
      healthy: 300,
      ...(outage === undefined ? {} : { outage }),
    }),
  ];
}

function rounds(success: number, failure: number): readonly MetricPoint[] {
  return (
    [
      ['success', success],
      ['failure', failure],
      ['provider_unavailable', 1],
    ] as const
  ).flatMap(([outcome, perSecond]) =>
    counter({
      name: 'billing.reconciliation.rounds',
      environment: ENV,
      attributes: { 'app.outcome': outcome },
      perSecond,
      range: { fromMs: START - HOUR, toMs: NOW + 3 * HOUR, stepMs: 5 * MINUTE },
    })
  );
}

function binding(input: {
  readonly nowMs: number;
  readonly samples: readonly MetricPoint[];
  readonly series?: readonly MetricPoint[];
  readonly slis: readonly string[];
}) {
  return {
    spec: 'live',
    nowMs: () => input.nowMs,
    measure: metricMeasures({
      source: staticMetricSource([
        ...(input.series ?? []).filter((point) => point.atMs <= input.nowMs),
        ...input.samples,
      ]),
      environment: ENV,
      slis: input.slis,
    }),
    alerting: alertingBinding(),
  };
}

async function verdicts(input: Parameters<typeof binding>[0], text: string) {
  const checked = await checkObjectiveSpec({ text, binding: binding(input) });
  return Object.fromEntries(checked.results.map((r) => [r.slo, r.evaluation]));
}

async function fastBurn(
  input: Parameters<typeof binding>[0],
  text: string,
  sloName: string
) {
  const parsed = parseOpenSlo(text);
  if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
  const slo = parsed.doc.slos.find((s) => s.name === sloName);
  if (slo === undefined) throw new Error(`no ${sloName}`);
  const results = await measureAlerts({
    doc: parsed.doc,
    slo,
    binding: binding(input),
  });
  const fast = results.find((r) => r.policy.endsWith('fast-burn'));
  if (fast === undefined) throw new Error(`no fast burn for ${sloName}`);
  return fast;
}

function sentEarlyOrLate(samples: readonly MetricPoint[]): MetricPoint[] {
  return samples.map((point, minute) => ({
    ...point,
    atMs: point.atMs + (minute % 2 ? 16_000 : 14_000),
  }));
}

const NOW = START + WEEK;
const STALL: Outage = { fromMs: NOW - 2 * HOUR, toMs: NOW - 30 * MINUTE };

describe('subscription recovery with webhooks down', () => {
  test('keeps every objective when reconciliation keeps up on its own', async () => {
    const results = await verdicts(
      {
        nowMs: NOW,
        samples: recoverySamples(NOW),
        series: rounds(0.01, 0),
        slis: [...GAUGE_SLIS, ROUNDS_SLI],
      },
      RECOVERY
    );
    for (const name of [
      'no-subscription-change-waits-long',
      'subscriptions-are-rechecked-regularly',
      'subscription-rechecks-finish',
    ])
      expect(results[name]?.met, results[name]?.detail).toBe(true);
  });
});

describe('subscription recovery: reports sent a little early or late', () => {
  test('keeps the minute objectives whichever second they are judged at', async () => {
    const jittered = sentEarlyOrLate(recoverySamples(NOW));
    for (const second of [7, 15, 23, 46]) {
      const results = await verdicts(
        {
          nowMs: NOW + second * 1000,
          samples: jittered,
          slis: GAUGE_SLIS,
        },
        RECOVERY
      );
      for (const name of [
        'no-subscription-change-waits-long',
        'subscriptions-are-rechecked-regularly',
      ])
        expect(results[name]?.met, results[name]?.detail).toBe(true);
    }
  });
});

describe('subscription recovery: stalls', () => {
  test('breaks when reconciliation stalls long enough for paid changes to wait', async () => {
    const results = await verdicts(
      {
        nowMs: NOW,
        samples: recoverySamples(NOW, STALL),
        slis: GAUGE_SLIS,
      },
      RECOVERY
    );
    expect(results['no-subscription-change-waits-long']?.met).toBe(false);
    expect(results['subscriptions-are-rechecked-regularly']?.met).toBe(false);
  });

  test('a stall pages while it lasts and the page clears once reconciliation catches up', async () => {
    const during = await fastBurn(
      {
        nowMs: STALL.toMs,
        samples: recoverySamples(STALL.toMs, STALL),
        slis: GAUGE_SLIS,
      },
      RECOVERY,
      'no-subscription-change-waits-long'
    );
    expect(during.ok).toBe(false);
    const recovered = NOW + 2 * HOUR;
    const after = await fastBurn(
      {
        nowMs: recovered,
        samples: recoverySamples(recovered, STALL),
        slis: GAUGE_SLIS,
      },
      RECOVERY,
      'no-subscription-change-waits-long'
    );
    expect(after.ok, after.detail).toBe(true);
  });
});

describe('subscription recovery: provider outages', () => {
  test('a provider outage is not a failed recheck', async () => {
    const results = await verdicts(
      {
        nowMs: NOW,
        samples: [],
        series: rounds(0.01, 0),
        slis: [ROUNDS_SLI],
      },
      RECOVERY
    );
    expect(results['subscription-rechecks-finish']?.met).toBe(true);
    const failing = await verdicts(
      {
        nowMs: NOW,
        samples: [],
        series: rounds(0.01, 0.001),
        slis: [ROUNDS_SLI],
      },
      RECOVERY
    );
    expect(failing['subscription-rechecks-finish']?.met).toBe(false);
  });
});

describe('queued work that never starts', () => {
  const stuck = (untilMs: number, outage?: Outage) => [
    ...minuteGauge({
      name: 'outbox.ready.age',
      untilMs,
      healthy: 2,
      ...(outage === undefined ? {} : { outage }),
    }),
  ];
  const SLI = 'minutes-with-no-queued-work-stuck-over-five-minutes';

  test('is seen while it waits, and the page clears once it drains', async () => {
    const healthy = await verdicts(
      { nowMs: NOW, samples: stuck(NOW), slis: [SLI] },
      BACKGROUND
    );
    expect(healthy['queued-work-never-sits-stuck']?.met).toBe(true);
    const broken = await verdicts(
      { nowMs: NOW, samples: stuck(NOW, STALL), slis: [SLI] },
      BACKGROUND
    );
    expect(broken['queued-work-never-sits-stuck']?.met).toBe(false);
    const during = await fastBurn(
      { nowMs: STALL.toMs, samples: stuck(STALL.toMs, STALL), slis: [SLI] },
      BACKGROUND,
      'queued-work-never-sits-stuck'
    );
    expect(during.ok).toBe(false);
    const recovered = NOW + 2 * HOUR;
    const after = await fastBurn(
      { nowMs: recovered, samples: stuck(recovered, STALL), slis: [SLI] },
      BACKGROUND,
      'queued-work-never-sits-stuck'
    );
    expect(after.ok, after.detail).toBe(true);
  });
});

describe('webhook health', () => {
  const WEBHOOK_ALERTS = [
    'billing-callbacks-refused',
    'billing-webhooks-missed',
    'billing-webhooks-late',
    'billing-recheck-backlog',
    'billing-provider-unavailable',
  ];

  test('alerts as degraded performance and never pages', () => {
    for (const key of WEBHOOK_ALERTS) {
      const rule = PIPELINE_ALERTS.find((r) => r.key === key);
      expect(rule?.severity, key).toBe('ticket');
    }
  });

  const timeliness = (outcomes: Readonly<Record<string, number>>) =>
    Object.entries(outcomes).flatMap(([outcome, count]) =>
      counter({
        name: 'billing.webhook.timeliness',
        environment: ENV,
        attributes: { 'app.outcome': outcome },
        perSecond: count / (5 * 3600),
        range: { fromMs: NOW - 6 * HOUR + MINUTE, toMs: NOW, stepMs: HOUR },
      })
    );
  const fires = async (
    key: string,
    outcomes: Readonly<Record<string, number>>
  ) => {
    const rule = PIPELINE_ALERTS.find((r) => r.key === key);
    if (rule === undefined) throw new Error(`no ${key}`);
    const firings = await rule.firing({
      source: staticMetricSource(timeliness(outcomes)),
      environment: ENV,
      nowMs: NOW,
    });
    return firings.length > 0;
  };

  test('reads missed webhooks only while none arrive first, and lag only while late ones outnumber them', async () => {
    expect(await fires('billing-webhooks-missed', { missed: 3 })).toBe(true);
    expect(
      await fires('billing-webhooks-missed', { missed: 3, first: 1 })
    ).toBe(false);
    expect(await fires('billing-webhooks-missed', { missed: 2 })).toBe(false);
    expect(await fires('billing-webhooks-late', { late: 4, first: 3 })).toBe(
      true
    );
    expect(await fires('billing-webhooks-late', { late: 4, first: 4 })).toBe(
      false
    );
  });
});

test('a silent reconciler is the one recovery signal that pages', () => {
  const docs = objectiveFiles().map((f) => f.doc);
  const quiet = evidenceFreshnessRules(docs).filter((r) =>
    r.key.startsWith('slo-')
  );
  const rechecks = quiet.filter((r) =>
    r.covers.includes('subscriptions-are-rechecked-regularly')
  );
  expect(rechecks.map((r) => r.severity).sort()).toEqual(['page', 'ticket']);
  expect(rechecks.every((r) => r.productionOnly)).toBe(true);
  expect([...(rechecks[0]?.covers ?? [])].sort()).toEqual([
    'no-subscription-change-waits-long',
    'subscription-rechecks-finish',
    'subscriptions-are-rechecked-regularly',
  ]);
});
