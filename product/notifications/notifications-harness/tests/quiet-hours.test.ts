import { expect, test } from 'bun:test';
import { pushWindow } from '@product/notifications-push-server/quiet-hours';

const DAY = 86_400_000;
test('quiet hours include 10 pm, exclude 8 am and expire an offline push before bed', () => {
  const start = Date.parse('2026-12-30T22:00:00Z');
  const end = Date.parse('2026-12-31T08:00:00Z');
  expect(pushWindow('UTC', start - 1, DAY)).toEqual({ keepForMs: 1 });
  expect(pushWindow('UTC', start, DAY).deferUntil).toBe(end);
  expect(pushWindow('UTC', end - 1, DAY).deferUntil).toBe(end);
  expect(pushWindow('UTC', end, DAY)).toEqual({ keepForMs: 14 * 3_600_000 });
  expect(pushWindow(null, start, DAY)).toEqual({ keepForMs: DAY });
});

test.each([
  ['2026-03-08T03:00:00Z', '2026-03-08T12:00:00Z'],
  ['2026-11-01T02:00:00Z', '2026-11-01T13:00:00Z'],
])('wake at 8 am across a clock change after %s', (start, end) => {
  expect(
    pushWindow('America/New_York', Date.parse(start), DAY).deferUntil
  ).toBe(Date.parse(end));
});
