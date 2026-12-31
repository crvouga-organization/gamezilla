import { expect, test } from 'bun:test';
import {
  offsetMs,
  TIME_ZONES,
  type TimeZone,
} from '@platform/clock-shared/time-zones';
import { enterTimeZone } from '@platform/test-runtime-shared/enter-time-zone';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

type Range = {
  readonly fromYear: number;
  readonly toYear: number;
  readonly everyMs: number;
};

const MANY_YEARS: Range = {
  fromYear: 2024,
  toYear: 2040,
  everyMs: 6 * HOUR_MS,
};
const TO_THE_HALF_HOUR: Range = {
  fromYear: 2027,
  toYear: 2028,
  everyMs: 30 * MINUTE_MS,
};

function isAsOnADevice(zone: TimeZone, instant: number): boolean {
  const shown = new Date(instant);
  const device = Date.UTC(
    shown.getFullYear(),
    shown.getMonth(),
    shown.getDate(),
    shown.getHours(),
    shown.getMinutes()
  );
  return device - instant === offsetMs(zone, instant);
}

function firstDifference(
  zone: TimeZone,
  { fromYear, toYear, everyMs }: Range
): string | null {
  const end = Date.UTC(toYear + 1, 0, 1);
  let instant = Date.UTC(fromYear, 0, 1);
  for (const _step of Array(Math.floor((end - instant) / everyMs))) {
    if (!isAsOnADevice(zone, instant)) return new Date(instant).toISOString();
    instant += everyMs;
  }
  return null;
}

test.each(TIME_ZONES)(
  'the clocks of %s are those that a device there shows',
  (zone) => {
    const leave = enterTimeZone(zone);
    try {
      expect(firstDifference(zone, MANY_YEARS)).toBeNull();
      expect(firstDifference(zone, TO_THE_HALF_HOUR)).toBeNull();
    } finally {
      leave();
    }
  }
);
