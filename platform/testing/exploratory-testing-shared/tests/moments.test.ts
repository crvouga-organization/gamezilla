import { expect, test } from 'bun:test';
import type { TimeZone } from '@platform/clock-shared/time-zones';
import { offsetMs, TIME_ZONES } from '@platform/clock-shared/time-zones';
import { calendarFeatures } from '@platform/deterministic-scenario-shared/features';
import type { StartRange } from '@platform/deterministic-scenario-shared/target';
import { ANY_START } from '@platform/deterministic-scenario-shared/target';
import {
  clockChanges,
  localMidnight,
  momentsWithin,
} from '@platform/exploratory-testing-shared/moments';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Moment } from '@platform/test-runtime-shared/runtime-types';

const HOUR_MS = 3_600_000;

function drawn(starts: StartRange, count: number): readonly Moment[] {
  const draw = gen(momentsWithin(starts));
  const rng = createRng('moments');
  const moments: Moment[] = [];
  for (let at = 0; at < count; at += 1) moments.push(draw(rng));
  return moments;
}

function iso(instant: number | undefined): string {
  return new Date(instant ?? Number.NaN).toISOString();
}

test('offsets follow the zone and the season', () => {
  const summer = Date.UTC(2025, 6, 1);
  const winter = Date.UTC(2025, 0, 1);
  const hours = (zone: TimeZone, instant: number) =>
    offsetMs(zone, instant) / HOUR_MS;
  expect(hours('UTC', summer)).toBe(0);
  expect(hours('America/New_York', summer)).toBe(-4);
  expect(hours('America/New_York', winter)).toBe(-5);
  expect(hours('Asia/Kolkata', winter)).toBe(5.5);
  expect(hours('Pacific/Kiritimati', winter)).toBe(14);
});

test('the changes of a clock are found to the minute', () => {
  expect(clockChanges('Asia/Kolkata')).toEqual([]);
  expect(clockChanges('America/New_York').slice(0, 2).map(iso)).toEqual([
    '2027-03-14T07:00:00.000Z',
    '2027-11-07T06:00:00.000Z',
  ]);
  expect(clockChanges('America/New_York')).toHaveLength(12);
  expect(iso(clockChanges('Australia/Lord_Howe')[0])).toBe(
    '2027-04-03T15:00:00.000Z'
  );
});

test('a day begins at the midnight of the zone, also when the clocks change at midnight', () => {
  expect(iso(localMidnight('Asia/Kolkata', Date.UTC(2025, 0, 1)))).toBe(
    '2024-12-31T18:30:00.000Z'
  );
  expect(iso(localMidnight('Pacific/Pago_Pago', Date.UTC(2025, 0, 1)))).toBe(
    '2025-01-01T11:00:00.000Z'
  );
  expect(clockChanges('America/Havana').slice(0, 1).map(iso)).toEqual([
    iso(localMidnight('America/Havana', Date.UTC(2027, 2, 14))),
  ]);
});

test('generated moments reach every kind of edge within two hours, in every zone', () => {
  const reached = new Map<string, Set<string>>();
  for (const { startsAt = 0, zone = 'UTC' } of drawn(ANY_START, 4_000))
    for (const edge of calendarFeatures(zone, startsAt, startsAt + 2 * HOUR_MS))
      reached.set(edge, (reached.get(edge) ?? new Set()).add(zone));
  const everywhere = [...TIME_ZONES].sort();
  const zones = (edge: string) => [...(reached.get(edge) ?? [])].sort();
  expect(zones('crossed:utc midnight')).toEqual(everywhere);
  expect(zones('crossed:local midnight')).toEqual(everywhere);
  expect(zones('crossed:clock change')).toEqual(
    everywhere.filter((zone) => clockChanges(zone).length > 0)
  );
});

test('a world that opens in a few weeks only still meets every edge in them', () => {
  const starts = {
    firstMs: Date.UTC(2023, 11, 24, 6),
    lastMs: Date.UTC(2024, 0, 3, 18),
  };
  const moments = drawn(starts, 1_000).map(({ startsAt = 0 }) => startsAt);
  expect(Math.min(...moments)).toBeGreaterThanOrEqual(starts.firstMs);
  expect(Math.max(...moments)).toBeLessThanOrEqual(starts.lastMs);
  const newYear = Date.UTC(2024, 0, 1);
  expect(
    moments.filter((at) => at < newYear && at > newYear - HOUR_MS).length
  ).toBeGreaterThan(50);
});

test('a world that mostly opens soon does, and still opens at any later time', () => {
  const inShares = (starts: StartRange) => {
    const span = starts.lastMs - starts.firstMs;
    const moments = drawn(starts, 1_000).map(({ startsAt = 0 }) => startsAt);
    expect(Math.min(...moments)).toBeGreaterThanOrEqual(starts.firstMs);
    expect(Math.max(...moments)).toBeLessThanOrEqual(starts.lastMs);
    return {
      soon: moments.filter((at) => at < starts.firstMs + 48 * HOUR_MS).length,
      late: moments.filter((at) => at > starts.lastMs - span / 2).length,
    };
  };
  const soon = inShares({ ...ANY_START, mostly: 'soon' });
  const anywhere = inShares(ANY_START);
  expect(soon.soon).toBeGreaterThan(200);
  expect(anywhere.soon).toBeLessThan(20);
  expect(soon.late).toBeGreaterThan(50);
});
