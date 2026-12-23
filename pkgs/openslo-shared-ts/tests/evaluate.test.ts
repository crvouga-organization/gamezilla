import { describe, expect, test } from 'bun:test';
import type { Measurement } from '@pkgs/openslo-shared-ts/evaluate';
import { evaluateObjective } from '@pkgs/openslo-shared-ts/evaluate';
import type { Objective, Sli, Slo } from '@pkgs/openslo-shared-ts/model';
import {
  events,
  HOUR,
  NOW,
  objective,
  RATIO_SLI,
  slo,
  THRESHOLD_SLI,
} from './objectives';

const evaluate = (input: {
  readonly slo?: Slo;
  readonly sli?: Sli;
  readonly objective: Objective;
  readonly measurement: Measurement;
  readonly nowMs?: number;
}) =>
  evaluateObjective({
    slo: input.slo ?? slo(),
    sli: input.sli ?? RATIO_SLI,
    objective: input.objective,
    measurement: input.measurement,
    nowMs: input.nowMs ?? NOW,
  });

const at = (atMs: number, good: boolean) => ({ atMs, good });

const samples = (values: readonly number[]): Measurement => ({
  kind: 'samples',
  samples: values.map((value, i) => ({ atMs: NOW - i * 1000, value })),
});

describe('ratio indicators', () => {
  test('good over total reaches the target', () => {
    const result = evaluate({
      objective: objective({ target: 0.9 }),
      measurement: { kind: 'events', events: events(9, 1) },
    });
    expect(result).toMatchObject({
      met: true,
      observed: 0.9,
      target: 0.9,
      considered: 10,
    });
    expect(result.detail).toContain('9/10 good events');
  });

  test('one bad event too many misses it', () => {
    const result = evaluate({
      objective: objective({ target: 0.9 }),
      measurement: { kind: 'events', events: events(8, 2) },
    });
    expect(result).toMatchObject({ met: false, observed: 0.8 });
  });

  test('a percent target is met exactly at its edge (99.9% of 1000)', () => {
    const result = evaluate({
      objective: objective({ target: 99.9 / 100 }),
      measurement: { kind: 'events', events: events(999, 1) },
    });
    expect(result.met).toBe(true);
  });
});

describe('threshold indicators', () => {
  const p95 = objective({ op: 'lt', value: 200, target: 0.95 });

  test('p95 under 200 ms holds when 95% of samples are under 200', () => {
    const values = [
      ...Array.from({ length: 95 }, () => 120),
      ...Array.from({ length: 5 }, () => 900),
    ];
    const result = evaluate({
      sli: THRESHOLD_SLI,
      objective: p95,
      measurement: samples(values),
    });
    expect(result).toMatchObject({
      met: true,
      observed: 0.95,
      considered: 100,
    });
    expect(result.detail).toContain('95/100 samples lt 200');
  });

  test('a sample at the threshold is not under it', () => {
    const values = [
      ...Array.from({ length: 94 }, () => 120),
      ...Array.from({ length: 6 }, () => 200),
    ];
    const result = evaluate({
      sli: THRESHOLD_SLI,
      objective: p95,
      measurement: samples(values),
    });
    expect(result.met).toBe(false);
  });

  test.each([
    ['lte', 200, true],
    ['gt', 199, true],
    ['gte', 201, false],
  ] as const)('op %s %d', (op, value, met) => {
    const result = evaluate({
      sli: THRESHOLD_SLI,
      objective: objective({ op, value, target: 1 }),
      measurement: samples([200, 200]),
    });
    expect(result.met).toBe(met);
  });
});

describe('the window', () => {
  test('holds events at both of its ends and nothing beyond them', () => {
    const measurement: Measurement = {
      kind: 'events',
      events: [
        at(NOW - HOUR - 1, false),
        at(NOW - HOUR, true),
        at(NOW, true),
        at(NOW + 1, false),
      ],
    };
    const result = evaluate({
      objective: objective({ target: 1 }),
      measurement,
    });
    expect(result).toMatchObject({ met: true, considered: 2 });
  });

  test('no events in the window is no evidence, not a pass', () => {
    const result = evaluate({
      objective: objective({ target: 0.5 }),
      measurement: { kind: 'events', events: [at(NOW - 2 * HOUR, true)] },
    });
    expect(result).toMatchObject({
      met: false,
      observed: null,
      considered: 0,
      noEvidence: true,
    });
    expect(result.detail).toContain('no evidence');
  });

  test('a failing window is never marked as no evidence', () => {
    const result = evaluate({
      objective: objective({ target: 1 }),
      measurement: { kind: 'events', events: [at(NOW - 1, false)] },
    });
    expect(result.met).toBe(false);
    expect(result.noEvidence).toBeUndefined();
  });
});

describe('the window', () => {
  test('a calendar window starts at its period, not one duration back', () => {
    const daily = slo({
      window: {
        duration: '1d',
        isRolling: false,
        calendar: { startTime: '2026-01-01 00:00:00', timeZone: 'UTC' },
      },
    });
    const measurement: Measurement = {
      kind: 'events',
      events: [
        at(Date.UTC(2026, 8, 27, 23), false),
        at(Date.UTC(2026, 8, 28, 1), true),
      ],
    };
    const result = evaluate({
      slo: daily,
      objective: objective({ target: 1 }),
      measurement,
    });
    expect(result).toMatchObject({ met: true, considered: 1 });
  });
});

describe('the wrong kind of measurement', () => {
  test('samples for a ratio indicator', () => {
    const result = evaluate({
      objective: objective(),
      measurement: samples([1]),
    });
    expect(result).toMatchObject({ met: false, observed: null });
    expect(result.detail).toContain(
      'is measured as events, but the measure returned samples'
    );
  });

  test('events for a threshold indicator', () => {
    const result = evaluate({
      sli: THRESHOLD_SLI,
      objective: objective({ op: 'lt', value: 1 }),
      measurement: { kind: 'events', events: events(1, 0) },
    });
    expect(result.detail).toContain(
      'is measured as samples, but the measure returned events'
    );
  });
});

const hourly = slo({
  budgetingMethod: 'Timeslices',
  window: { duration: '4h', isRolling: true, calendar: null },
});
const perHour = objective({
  target: 0.75,
  timeSliceTarget: 0.9,
  timeSliceWindow: '1h',
});
const slice = (index: number, goods: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({
    atMs: NOW - 4 * HOUR + index * HOUR + i * 1000,
    good: i < goods,
  }));

describe('timeslices', () => {
  test('good slices over slices reach the target', () => {
    const measurement: Measurement = {
      kind: 'events',
      events: [
        ...slice(0, 10, 10),
        ...slice(1, 9, 10),
        ...slice(2, 10, 10),
        ...slice(3, 1, 10),
      ],
    };
    const result = evaluate({ slo: hourly, objective: perHour, measurement });
    expect(result).toMatchObject({ met: true, observed: 0.75, considered: 40 });
    expect(result.detail).toContain('3/4 good 1h slices');
  });

  test('a burst that spoils one more slice misses it', () => {
    const measurement: Measurement = {
      kind: 'events',
      events: [
        ...slice(0, 10, 10),
        ...slice(1, 8, 10),
        ...slice(2, 10, 10),
        ...slice(3, 1, 10),
      ],
    };
    const result = evaluate({ slo: hourly, objective: perHour, measurement });
    expect(result).toMatchObject({ met: false, observed: 0.5 });
  });
});

describe('timeslices with named slow checks', () => {
  const named = (index: number, slow: readonly string[]) => ({
    atMs: NOW - 4 * HOUR + index * HOUR,
    good: slow.length === 0,
    ...(slow.length === 0 ? {} : { slow }),
  });

  test('say which checks spoiled the bad slices', () => {
    const measurement: Measurement = {
      kind: 'events',
      events: [
        named(0, []),
        named(1, ['api-ready']),
        named(2, ['api-ready', 'app-shell']),
        named(3, ['app-shell']),
      ],
    };
    const result = evaluate({ slo: hourly, objective: perHour, measurement });
    expect(result.met).toBe(false);
    expect(result.detail).toContain(
      '1/4 good 1h slices at 0.9, 4 events; bad slices by check: api-ready 2, app-shell 2'
    );
  });

  test('stay silent when no event names a slow check', () => {
    const measurement: Measurement = {
      kind: 'events',
      events: [...slice(0, 10, 10), ...slice(1, 1, 10)],
    };
    const result = evaluate({ slo: hourly, objective: perHour, measurement });
    expect(result.detail).not.toContain('bad slices by check');
  });
});

describe('timeslices', () => {
  test('an hour with no events counts neither way', () => {
    const measurement: Measurement = {
      kind: 'events',
      events: [...slice(0, 10, 10), ...slice(2, 10, 10)],
    };
    const result = evaluate({ slo: hourly, objective: perHour, measurement });
    expect(result).toMatchObject({ met: true, observed: 1 });
  });

  test('threshold samples slice the same way', () => {
    const fast = objective({
      op: 'lt',
      value: 200,
      target: 1,
      timeSliceTarget: 0.5,
      timeSliceWindow: '1h',
    });
    const measurement: Measurement = {
      kind: 'samples',
      samples: [
        { atMs: NOW - 3 * HOUR, value: 100 },
        { atMs: NOW - 3 * HOUR + 1, value: 900 },
        { atMs: NOW - HOUR, value: 150 },
      ],
    };
    const result = evaluate({
      slo: hourly,
      sli: THRESHOLD_SLI,
      objective: fast,
      measurement,
    });
    expect(result).toMatchObject({ met: true, observed: 1, considered: 3 });
  });
});

const day = 24 * HOUR;
function scheduled(
  schedule: string | string[],
  ages: readonly number[],
  nowMs = NOW
) {
  return evaluate({
    nowMs,
    slo: slo({
      budgetingMethod: 'Timeslices',
      labels: {
        'evidence-schedule':
          typeof schedule === 'string' ? [schedule] : schedule,
      },
      window: { duration: '7d', isRolling: true, calendar: null },
    }),
    objective: objective({
      timeSliceWindow: '1h',
      timeSliceTarget: 1,
      target: 1,
    }),
    measurement: {
      kind: 'events',
      events: ages.map((age) => at(nowMs - age, true)),
    },
  });
}
const healthRunStarts = [
  '2026-12-05T06:44:19Z',
  '2026-12-06T06:44:10Z',
  '2026-12-07T06:57:35Z',
  '2026-12-08T06:46:32Z',
  '2026-12-09T06:54:41Z',
  '2026-12-10T06:55:35Z',
  '2026-12-11T06:55:16Z',
];
const dailyAt = (now: string, runs: readonly string[]) =>
  scheduled(
    'daily',
    runs.map((run) => Date.parse(now) - Date.parse(run)),
    Date.parse(now)
  );
describe('daily checks across calendar days', () => {
  // regression: daily-check-days-drift-with-run-time
  test('a check on each of the seven days counts when runs drift by minutes', () => {
    expect(dailyAt('2026-12-11T06:55:30Z', healthRunStarts)).toMatchObject({
      met: true,
      observed: 1,
    });
  });
  test("today's check is not missing before it has run", () => {
    expect(dailyAt('2026-12-12T06:40:00Z', healthRunStarts).met).toBe(true);
  });
  test('a day with no check leaves the week incomplete', () => {
    const skipped = healthRunStarts.filter(
      (run) => !run.startsWith('2026-12-08')
    );
    const result = dailyAt('2026-12-11T06:55:30Z', skipped);
    expect(result).toMatchObject({ met: false, noEvidence: true });
    expect(result.detail).toContain('6/7 required check days');
  });
});

describe('scheduled checks in a rolling week', () => {
  test('a schedule must identify exactly one obligation', () => {
    expect(() => scheduled(['every-slice', 'daily'], [0])).toThrow(
      'Invalid evidence schedule'
    );
    expect(() => scheduled([], [0])).toThrow('Invalid evidence schedule');
  });
  test('seven readings in one day cannot replace seven daily checks', () => {
    const offsets = [0, 1, 2, 3, 4, 5, 6];
    expect(
      scheduled(
        'daily',
        offsets.map((i) => (i + 0.5) * day)
      ).met
    ).toBe(true);
    expect(
      scheduled(
        'daily',
        offsets.map((i) => i * HOUR)
      )
    ).toMatchObject({
      met: false,
      noEvidence: true,
    });
  });
  test('a second drill on a different day completes the week', () => {
    expect(scheduled('two-days-per-week', [0, HOUR]).met).toBe(false);
    expect(scheduled('two-days-per-week', [0, 3 * day]).met).toBe(true);
  });
  test('missing reports consume the budget and the end adds no extra slice', () => {
    expect(scheduled('every-slice', [0, 1]).observed).toBe(1 / 168);
    expect(
      scheduled(
        'every-slice',
        Array.from({ length: 168 }, (_, i) => (i + 0.5) * HOUR)
      ).met
    ).toBe(true);
  });
});

const MINUTE = HOUR / 60;
const reportedEveryMinute = (skippedMinute?: number) =>
  Array.from({ length: 180 }, (_, minute) => minute)
    .filter((minute) => minute !== skippedMinute)
    .map((minute) =>
      at(NOW - 2 * HOUR + minute * MINUTE + (minute % 2 ? 16 : 14) * 1000, true)
    );
const judgedAtSecond = (second: number, skippedMinute?: number) =>
  evaluate({
    nowMs: NOW + second * 1000,
    slo: slo({
      budgetingMethod: 'Timeslices',
      labels: { 'evidence-schedule': ['every-slice'] },
      window: { duration: '1h', isRolling: true, calendar: null },
    }),
    objective: objective({
      timeSliceWindow: '1m',
      timeSliceTarget: 1,
      target: 1,
    }),
    measurement: {
      kind: 'events',
      events: reportedEveryMinute(skippedMinute),
    },
  });

describe('a report every minute, judged at any second', () => {
  // regression: slo-minutes-cut-from-the-judging-instant
  test('send times a little early or late leave no minute missing', () => {
    for (let second = 0; second < 60; second++) {
      const result = judgedAtSecond(second);
      expect(result.observed, result.detail).toBe(1);
    }
  });

  test('a minute that sent no report is still missing', () => {
    for (let second = 0; second < 60; second++) {
      const result = judgedAtSecond(second, 90);
      expect(result.met, result.detail).toBe(false);
    }
  });
});
