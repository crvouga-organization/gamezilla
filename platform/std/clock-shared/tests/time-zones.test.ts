import { expect, test } from 'bun:test';
import { offsetMs, TIME_ZONES } from '@platform/clock-shared/time-zones';

const HOUR_MS = 60 * 60_000;
const hoursAhead = (zone: (typeof TIME_ZONES)[number], instant: string) =>
  offsetMs(zone, Date.parse(instant)) / HOUR_MS;

test.each([
  ['UTC', 0, 0],
  ['America/New_York', -5, -4],
  ['America/Havana', -5, -4],
  ['America/St_Johns', -3.5, -2.5],
  ['Asia/Kolkata', 5.5, 5.5],
  ['Australia/Lord_Howe', 11, 10.5],
  ['Europe/London', 0, 1],
  ['Pacific/Kiritimati', 14, 14],
  ['Pacific/Pago_Pago', -11, -11],
] as const)(
  '%s is %p hours ahead in January, %p in July',
  (zone, january, july) => {
    expect(hoursAhead(zone, '2027-01-15T12:00:00Z')).toBe(january);
    expect(hoursAhead(zone, '2027-07-15T12:00:00Z')).toBe(july);
  }
);

test.each([
  ['America/New_York', '2027-03-14T07:00:00Z', -5, -4],
  ['America/New_York', '2027-11-07T06:00:00Z', -4, -5],
  ['Europe/London', '2027-03-28T01:00:00Z', 0, 1],
  ['Europe/London', '2027-10-31T01:00:00Z', 1, 0],
  ['Australia/Lord_Howe', '2027-04-03T15:00:00Z', 11, 10.5],
  ['Australia/Lord_Howe', '2027-10-02T15:30:00Z', 10.5, 11],
] as const)('the clocks of %s change at %s', (zone, change, before, after) => {
  const instant = Date.parse(change);
  expect(offsetMs(zone, instant - 1) / HOUR_MS).toBe(before);
  expect(offsetMs(zone, instant) / HOUR_MS).toBe(after);
});

test('every place is covered', () => {
  expect(new Set(TIME_ZONES).size).toBe(9);
});
