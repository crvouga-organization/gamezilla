import { expect, test } from 'bun:test';
import {
  clockTime,
  duration,
  elapsed,
  relativeTime,
  utcTime,
} from '../src/time-text';

const NOW = Date.parse('2026-01-10T12:00:00Z');

test('relative time grows from just now to a date', () => {
  expect(relativeTime('2026-01-10T11:59:30Z', NOW)).toBe('just now');
  expect(relativeTime('2026-01-10T11:45:00Z', NOW)).toBe('15m ago');
  expect(relativeTime('2026-01-10T09:00:00Z', NOW)).toBe('3h ago');
  expect(relativeTime('2026-01-08T12:00:00Z', NOW)).toBe('2d ago');
  expect(relativeTime('2025-11-01T12:00:00Z', NOW)).toBe('2025-11-01');
  expect(relativeTime('2026-01-10T12:05:00Z', NOW)).toBe('just now');
  expect(relativeTime(undefined, NOW)).toBe('—');
  expect(relativeTime('soon', NOW)).toBe('soon');
});

test('a duration runs to its end, or to now while the run is active', () => {
  const start = '2026-01-10T11:00:00Z';
  expect(duration(start, '2026-01-10T11:00:42Z')).toBe('42s');
  expect(duration(start, '2026-01-10T11:05:00Z')).toBe('5m');
  expect(duration(start, '2026-01-10T11:05:09Z')).toBe('5m 9s');
  expect(duration(start, '2026-01-10T13:00:00Z')).toBe('2h');
  expect(duration(start, '2026-01-10T13:07:00Z')).toBe('2h 7m');
  expect(elapsed(start, NOW)).toBe('1h');
  expect(duration(start, undefined)).toBe('—');
  expect(duration(undefined, start)).toBe('—');
  expect(elapsed(undefined, NOW)).toBe('—');
});

test('times print in UTC', () => {
  expect(utcTime('2026-03-05T07:08:00Z')).toBe('Mar 5, 07:08 UTC');
  expect(utcTime(undefined)).toBe('—');
  expect(utcTime('later')).toBe('later');
  expect(clockTime(NOW)).toBe('12:00:00');
});
