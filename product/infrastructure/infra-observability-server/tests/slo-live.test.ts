import { describe, expect, test } from 'bun:test';
import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import { checkObjectiveSpec } from '@platform/openslo-shared/check';
import { measureAlerts } from '@platform/openslo-shared/check-alerts';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import type { ObjectivesBinding } from '@platform/openslo-shared/registry';
import { integrityRules } from '@product/infra-observability-server/integrity-alerts';
import { alertingBinding } from '@product/infra-observability-server/slo-alerts';
import { metricMeasures } from '@product/infra-observability-server/slo-live';
import { MATCHMAKING_CHECKS } from '@product/infra-observability-server/synthetic-checks';
import type { Range, Traffic } from './metric-fixtures';
import { DAY, gauge, httpTraffic, MINUTE, replays } from './metric-fixtures';
import { readRepoFile } from './specs';

const NOW = Date.UTC(2026, 9, 15, 12);
const HOUR = 3_600_000;
const ENV = 'prd';
const PEOPLE = ['sync', 'session', 'room', 'billing', 'app'];
const WEEK_AND_A_DAY: Range = {
  fromMs: NOW - 8 * DAY,
  toMs: NOW,
  stepMs: 5 * MINUTE,
};

const SUCCESS = readRepoFile(
  'product/app-shell/specs/request-success.openslo.yaml'
);
const SPEED = readRepoFile(
  'product/app-shell/specs/request-speed.openslo.yaml'
);

const healthyTraffic: readonly Traffic[] = [
  ...PEOPLE.map((group) => ({
    group,
    statusClass: '2xx',
    perSecond: 1,
    seconds: 0.08,
  })),
  { group: 'media', statusClass: '2xx', perSecond: 0.1, seconds: 4 },
  { group: 'machine', statusClass: '2xx', perSecond: 20, seconds: 0.3 },
  { group: 'telemetry', statusClass: '2xx', perSecond: 5, seconds: 0.05 },
];

function productSeries(
  traffic: readonly Traffic[],
  outcomes: Readonly<Record<string, number>> = { applied: 2, rejected: 0.2 }
): readonly MetricPoint[] {
  return [
    ...httpTraffic(ENV, traffic, WEEK_AND_A_DAY),
    ...replays(ENV, outcomes, WEEK_AND_A_DAY),
  ];
}

function binding(
  series: readonly MetricPoint[],
  slis: readonly string[]
): ObjectivesBinding {
  return {
    spec: 'live',
    nowMs: () => NOW,
    measure: metricMeasures({
      source: staticMetricSource(series),
      environment: ENV,
      slis,
    }),
    alerting: alertingBinding(),
  };
}

async function verdicts(
  text: string,
  series: readonly MetricPoint[],
  slis: readonly string[]
) {
  const checked = await checkObjectiveSpec({
    text,
    binding: binding(series, slis),
  });
  return Object.fromEntries(checked.results.map((r) => [r.slo, r]));
}

const SUCCESS_SLIS = ['people-requests-served', 'changes-saved-first-time'];
const SPEED_SLIS = [
  'saves-and-loads-answered-within-a-quarter-second',
  'saves-and-loads-answered-within-half-a-second',
  'sign-in-requests-answered-within-a-quarter-second',
  'sign-in-requests-answered-within-half-a-second',
  'people-requests-answered-within-a-second',
];

describe('a product that behaves', () => {
  test('meets every objective, judged on people alone', async () => {
    const success = await verdicts(
      SUCCESS,
      productSeries(healthyTraffic),
      SUCCESS_SLIS
    );
    const speed = await verdicts(
      SPEED,
      productSeries(healthyTraffic),
      SPEED_SLIS
    );
    for (const result of [...Object.values(success), ...Object.values(speed)]) {
      expect(result.evaluation.met, result.evaluation.detail).toBe(true);
    }
  });
});

// regression: availability-objective-measured-from-ci-history-only
describe('a product that degrades', () => {
  test('failures people meet break availability', async () => {
    const broken = healthyTraffic.map((t) =>
      t.group === 'sync' ? { ...t, statusClass: '5xx' } : t
    );
    const results = await verdicts(
      SUCCESS,
      productSeries(broken),
      SUCCESS_SLIS
    );
    expect(results['the-app-serves-people']?.evaluation.met).toBe(false);
    expect(results['the-app-serves-people']?.evaluation.observed).toBeCloseTo(
      4.1 / 5.1,
      6
    );
  });
});

describe('a product that degrades: who is failing', () => {
  test('failures only machines meet do not', async () => {
    const machinesFail = healthyTraffic.map((t) =>
      t.group === 'machine' || t.group === 'telemetry'
        ? { ...t, statusClass: '5xx' }
        : t
    );
    const results = await verdicts(
      SUCCESS,
      productSeries(machinesFail),
      SUCCESS_SLIS
    );
    expect(results['the-app-serves-people']?.evaluation.met).toBe(true);
  });

  test('a client mistake is not a failure of the app', async () => {
    const refused = healthyTraffic.map((t) =>
      t.group === 'sync' ? { ...t, statusClass: '4xx' } : t
    );
    const results = await verdicts(
      SUCCESS,
      productSeries(refused),
      SUCCESS_SLIS
    );
    expect(results['the-app-serves-people']?.evaluation.met).toBe(true);
  });

  test('replays the database failed break saving, but rules turning one down do not', async () => {
    const turnedDown = await verdicts(
      SUCCESS,
      productSeries(healthyTraffic, { applied: 1, rejected: 5 }),
      SUCCESS_SLIS
    );
    expect(turnedDown['changes-are-saved']?.evaluation.met).toBe(true);
    const failing = await verdicts(
      SUCCESS,
      productSeries(healthyTraffic, { applied: 1, failed: 0.01 }),
      SUCCESS_SLIS
    );
    expect(failing['changes-are-saved']?.evaluation.met).toBe(false);
  });
});

describe('a product that degrades: how slowly', () => {
  test('slow answers people wait on break both speed objectives by their own bound', async () => {
    const slowish = healthyTraffic.map((t) =>
      t.group === 'sync' ? { ...t, seconds: 0.5 } : t
    );
    const results = await verdicts(SPEED, productSeries(slowish), SPEED_SLIS);
    expect(results['saves-and-loads-are-quick']?.evaluation.met).toBe(false);
    expect(
      results['saves-and-loads-are-quick']?.evaluation.observed
    ).toBeCloseTo(0, 6);
    expect(results['saves-and-loads-never-stall']?.evaluation.met).toBe(true);
    expect(results['signing-in-is-quick']?.evaluation.met).toBe(true);
    expect(results['the-app-never-leaves-people-waiting']?.evaluation.met).toBe(
      true
    );
    const verySlow = healthyTraffic.map((t) =>
      t.group === 'sync' ? { ...t, seconds: 6 } : t
    );
    const worse = await verdicts(SPEED, productSeries(verySlow), SPEED_SLIS);
    expect(worse['saves-and-loads-never-stall']?.evaluation.met).toBe(false);
    expect(worse['the-app-never-leaves-people-waiting']?.evaluation.met).toBe(
      false
    );
    expect(
      worse['the-app-never-leaves-people-waiting']?.evaluation.observed
    ).toBeCloseTo(0.8, 6);
  });

  test('slow generated speech and slow machines do not count against speed', async () => {
    const slowElsewhere = healthyTraffic.map((t) =>
      t.group === 'media' || t.group === 'machine' ? { ...t, seconds: 30 } : t
    );
    const results = await verdicts(
      SPEED,
      productSeries(slowElsewhere),
      SPEED_SLIS
    );
    expect(Object.values(results).every((r) => r.evaluation.met)).toBe(true);
  });

  test("another environment's traffic is not this environment's", async () => {
    const otherEnvironment = httpTraffic(
      'dev',
      healthyTraffic.map((t) => ({ ...t, statusClass: '5xx' })),
      WEEK_AND_A_DAY
    );
    const results = await verdicts(
      SUCCESS,
      [...productSeries(healthyTraffic), ...otherEnvironment],
      SUCCESS_SLIS
    );
    expect(results['the-app-serves-people']?.evaluation.met).toBe(true);
  });
});

describe('a product that is silent', () => {
  test('with no series at all is no evidence, never a pass', async () => {
    const results = await verdicts(SUCCESS, [], SUCCESS_SLIS);
    for (const result of Object.values(results)) {
      expect(result.evaluation.met).toBe(false);
      expect(result.evaluation.detail).toContain('no evidence');
    }
  });

  test('a backend that errors fails with the reason', async () => {
    const checked = await checkObjectiveSpec({
      text: SUCCESS,
      binding: {
        spec: 'live',
        nowMs: () => NOW,
        measure: metricMeasures({
          source: {
            points: async () => {
              throw new Error(
                'the object store answered 403 (the key cannot read telemetry/)'
              );
            },
          },
          environment: ENV,
          slis: SUCCESS_SLIS,
        }),
      },
    });
    expect(checked.results.every((r) => !r.evaluation.met)).toBe(true);
    expect(checked.results[0]?.evaluation.detail).toContain(
      'the key cannot read telemetry/'
    );
  });
});

describe('asking the archive', () => {
  test('reads only the metric an indicator needs, over the window it judges', async () => {
    const asked: { fromMs: number; toMs: number; names: readonly string[] }[] =
      [];
    const inner = staticMetricSource(productSeries(healthyTraffic));
    const source: MetricSource = {
      points: async (window, names) => {
        asked.push({ ...window, names });
        return inner.points(window, names);
      },
    };
    const measure = metricMeasures({
      source,
      environment: ENV,
      slis: ['people-requests-served'],
    })['people-requests-served'];
    const measured = await measure?.({
      nowMs: NOW,
      startMs: NOW - HOUR,
      endMs: NOW,
    });
    expect(asked).toEqual([
      { fromMs: NOW - HOUR, toMs: NOW, names: ['http.server.requests'] },
    ]);
    if (measured?.kind !== 'totals') throw new Error('expected totals');
    expect(measured.total).toBeCloseTo(5.1 * 3600, 6);
    expect(measured.good).toBeCloseTo(measured.total, 6);
  });

  test('refuses an indicator the catalog does not have, and no environment', () => {
    const source = staticMetricSource([]);
    expect(() =>
      metricMeasures({ source, environment: ENV, slis: ['nope'] })
    ).toThrow('no metric indicator named nope');
    expect(() =>
      metricMeasures({ source, environment: ' ', slis: [] })
    ).toThrow('need an environment');
  });
});

describe('alerts on the same product', () => {
  const parsed = parseOpenSlo(SUCCESS);
  if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
  const serves = parsed.doc.slos.find(
    (slo) => slo.name === 'the-app-serves-people'
  );
  if (serves === undefined) throw new Error('no slo');

  test('stay quiet on a healthy product, with the budget in the message', async () => {
    const results = await measureAlerts({
      doc: parsed.doc,
      slo: serves,
      binding: binding(productSeries(healthyTraffic), SUCCESS_SLIS),
    });
    expect(results.map((r) => r.ok)).toEqual([true, true, true, true]);
    expect(results[0]?.detail).toContain('100% of the 7d error budget remains');
  });

  test('page with the bun obs command when people meet failures', async () => {
    const broken = healthyTraffic.map((t) =>
      t.group === 'sync' ? { ...t, statusClass: '5xx' } : t
    );
    const results = await measureAlerts({
      doc: parsed.doc,
      slo: serves,
      binding: binding(productSeries(broken), SUCCESS_SLIS),
    });
    expect(results.every((r) => !r.ok)).toBe(true);
    const fast = results.find((r) => r.policy.endsWith('fast-burn'));
    expect(fast?.detail).toContain('PAGE the-app-serves-people');
    expect(fast?.detail).toContain('Owner: runtime');
    expect(fast?.detail).toContain(
      'Investigate with: bun obs errors --since 1h --source prod'
    );
    const ticket = results.find((r) => r.policy.endsWith('budget-drift'));
    expect(ticket?.detail).toContain('bun obs errors --since 3d --source prod');
  });
});

const hourly = (failing: ReadonlySet<number>, environment = ENV) =>
  gauge({
    name: 'synthetic.check.result',
    environment,
    attributes: { 'app.synthetic.check': 'auth.sign-in' },
    points: Array.from({ length: 168 }, (_, i) => ({
      atMs: NOW - i * HOUR - 60_000,
      value: failing.has(i) ? 0 : 1,
    })),
  });

// regression: ci-provider-native-health-history
describe("the team's checks from outside", () => {
  const SIGN_IN = readRepoFile('product/auth/specs/signing-in.openslo.yaml');
  const judge = async (samples: readonly MetricPoint[]) => {
    const checked = await checkObjectiveSpec({
      text: SIGN_IN,
      binding: {
        spec: 'live',
        nowMs: () => NOW,
        measure: metricMeasures({
          source: staticMetricSource(samples),
          environment: ENV,
          slis: ['sign-in-checks-passing'],
        }),
      },
    });
    const [only] = checked.results;
    if (only === undefined) throw new Error('no verdict');
    return only.evaluation;
  };

  test('one failed checked hour breaches the strict weekly promise', async () => {
    const healthy = await judge(hourly(new Set()));
    expect(healthy.met, healthy.detail).toBe(true);
    const failed = await judge(hourly(new Set([3])));
    expect(failed.met).toBe(false);
    expect(failed.detail).toContain('167/168 good 1h slices');
  });

  test('that did not run are no evidence, never a pass', async () => {
    const silent = await judge([]);
    expect(silent.met).toBe(false);
    expect(silent.detail).toContain('no evidence');
  });

  test("of another environment are not this environment's", async () => {
    const elsewhere = await judge([
      ...hourly(new Set()),
      ...hourly(new Set(Array.from({ length: 168 }, (_, i) => i)), 'dev'),
    ]);
    expect(elsewhere.met).toBe(true);
  });

  test('page on the first failed check, sliced by check, with no budget to wait on', () => {
    const parsed = parseOpenSlo(SIGN_IN);
    if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
    const rule = integrityRules([parsed.doc]).find((r) =>
      r.covers.includes('people-can-sign-in')
    );
    expect(rule?.severity).toBe('page');
    expect(rule?.window).toBe('5m');
  });
});

const games = [
  'battleship.battleship-health',
  'connect-four.connect-four-health',
  'journeys.back-from-quoridor',
  'journeys.battleship-game',
  'journeys.chess-puzzle-history',
  'journeys.connect-four-game',
  'journeys.critical-journeys',
  'journeys.game-session',
  'journeys.hearts-first-trick',
  'journeys.hearts-start',
  'journeys.join-and-offline',
  'journeys.light-cycles-start',
  ...MATCHMAKING_CHECKS,
  'journeys.multiplayer-game',
  'journeys.numberlink-packs',
  'journeys.pong-game',
  'journeys.quoridor-game',
  'journeys.recover-game-session',
  'journeys.return-to-quoridor',
  'journeys.sokoban-packs',
  'journeys.word-tiles-start',
  'quoridor.quoridor-health',
];
const runs = (brokenFor: number) =>
  games.map((game) =>
    gauge({
      name: 'synthetic.check.result',
      environment: ENV,
      attributes: { 'app.synthetic.check': game },
      points: Array.from({ length: 168 }, (_, i) => ({
        atMs: NOW - i * HOUR - 60_000,
        value: game === 'journeys.matchmaking-pong' && i < brokenFor ? 0 : 1,
      })),
    })
  );

// regression: one-broken-game-never-pages
describe('one broken game among the journeys', () => {
  const JOURNEYS = readRepoFile(
    'product/journeys/specs/game-journeys.openslo.yaml'
  );

  // regression: slo-missing-game-check-judged-healthy
  test('a missing game check cannot borrow the other games successful results', async () => {
    const checked = await checkObjectiveSpec({
      text: JOURNEYS,
      binding: {
        spec: 'live',
        nowMs: () => NOW,
        measure: metricMeasures({
          source: staticMetricSource(
            runs(0)
              .filter(
                (_, index) => games[index] !== 'journeys.matchmaking-hearts'
              )
              .flat()
          ),
          environment: ENV,
          slis: ['game-journeys-passing'],
        }),
      },
    });
    expect(checked.results[0]?.evaluation.met).toBe(false);
  });

  test('breaks the promise, and pages for that game alone, when every other check passes', async () => {
    const judged = (brokenFor: number) =>
      checkObjectiveSpec({
        text: JOURNEYS,
        binding: {
          spec: 'live',
          nowMs: () => NOW,
          measure: metricMeasures({
            source: staticMetricSource(runs(brokenFor).flat()),
            environment: ENV,
            slis: ['game-journeys-passing'],
          }),
        },
      });
    expect((await judged(0)).results[0]?.evaluation.met).toBe(true);
    expect((await judged(1)).results[0]?.evaluation.met).toBe(false);
    const parsed = parseOpenSlo(JOURNEYS);
    if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
    const rule = integrityRules([parsed.doc])[0];
    expect(rule?.severity).toBe('page');
  });
});
