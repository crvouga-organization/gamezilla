import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { ResultPeriod } from '@platform/sync-engine-shared/result-query';
import fc from 'fast-check';
import { ANSWERED_IN_MS, openScreen } from './open-screen';

const STALE_AFTER_MS = 5_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const aNumber = {
  '~standard': {
    version: 1 as const,
    vendor: 'query-observer',
    validate: (value: unknown) =>
      typeof value === 'number'
        ? { value }
        : { issues: [{ message: 'a number is needed' }] },
  },
};

const onlineNow = defineQuery({
  name: 'onlineNow',
  staleAfterMs: STALE_AFTER_MS,
  result: aNumber,
});

const winsToday = defineQuery({
  name: 'winsToday',
  staleAfterMs: STALE_AFTER_MS,
  result: aNumber,
  period: (nowMs): ResultPeriod => {
    const day = Math.floor(nowMs / DAY_MS);
    return { key: `day-${day}`, endsAtMs: (day + 1) * DAY_MS };
  },
});

const pausesBetween = (asks: readonly number[]): readonly number[] =>
  asks.slice(1).map((at, index) => at - (asks[index] ?? 0));

function expectOnTimeAfter(pauses: readonly number[]): void {
  const { wait, asks, ask, screen } = openScreen(onlineNow);
  const extra = new Set<number>();
  const leave = screen.subscribe(() => undefined);
  for (const pause of pauses) {
    wait(pause);
    extra.add(asks.length);
    ask();
  }
  wait(30_000);
  leave();
  for (const [index, at] of asks.entries()) {
    if (index === 0 || extra.has(index)) continue;
    const answeredAt = asks
      .slice(0, index)
      .map((asked) => asked + ANSWERED_IN_MS)
      .filter((answered) => answered <= at);
    expect(at - Math.max(...answeredAt)).toBe(STALE_AFTER_MS + 1);
  }
}

test('a deliberate repeat asks once for the same versioned result and leaves normal opens alone', () => {
  const { screen, subscriptions, wait } = openScreen(onlineNow);
  const first = screen.subscribe(() => undefined);
  wait(ANSWERED_IN_MS);
  first();
  const again = screen.subscribe(() => undefined, { asksAgain: true });
  const shared = screen.subscribe(() => undefined);
  shared();
  again();
  const ordinary = screen.subscribe(() => undefined);
  ordinary();

  const scope = {
    name: onlineNow.name,
    params: {},
    version: onlineNow.version,
  };
  expect(subscriptions).toEqual([scope, { ...scope, asksAgain: true }, scope]);
});

describe('a question that is open on a screen', () => {
  // regression: every-open-question-was-asked-twice
  test('is asked once, as soon as its answer is out of date', () => {
    const { wait, asks, screen } = openScreen(onlineNow);
    const leave = screen.subscribe(() => undefined);
    wait(60_000);
    leave();

    expect(pausesBetween(asks)).toEqual(
      Array.from({ length: 11 }, () => STALE_AFTER_MS + ANSWERED_IN_MS + 1)
    );
    expect(screen.getSnapshot()).toMatchObject({
      availability: 'available',
      value: 7,
    });
  });

  test('is asked no more often after somebody else asked for a new answer', () => {
    const { wait, asks, ask, screen } = openScreen(onlineNow);
    const leave = screen.subscribe(() => undefined);
    wait(2_000);
    ask();
    const before = asks.length;
    wait(60_000);
    leave();

    expect(asks.length - before).toBeLessThanOrEqual(60_000 / STALE_AFTER_MS);
  });

  test('is not asked any more once the screen is left', () => {
    const { wait, asks, screen } = openScreen(onlineNow);
    let leave = (): void => undefined;
    leave = screen.subscribe(() => {
      if (asks.length === 3) leave();
    });
    wait(60_000);

    expect(asks).toHaveLength(3);
  });

  test('waits exactly until its newest answer is out of date, whatever else asks', async () => {
    await assertProperty(
      'extra refreshes only move the next question',
      fc.property(
        fc.array(fc.integer({ min: 1, max: 9_000 }), { maxLength: 12 }),
        expectOnTimeAfter
      )
    );
  });

  test('does not ask again at the instant an outside answer arrives', () => {
    expectOnTimeAfter([5_001]);
  });

  test('does not ask again at the instant a later outside answer arrives', () => {
    expectOnTimeAfter([2_945, 5_001]);
  });
});

describe('an open question on a device whose clock is set', () => {
  // regression: setting-the-clock-back-froze-open-questions
  test('goes on being asked, whether the clock is set back or forward', () => {
    for (const change of [-HOUR_MS, -DAY_MS, HOUR_MS, 40 * DAY_MS]) {
      const { wait, asks, screen, moveClock } = openScreen(
        onlineNow,
        400 * DAY_MS
      );
      const leave = screen.subscribe(() => undefined);
      wait(12_000);
      moveClock(change);
      const before = asks.length;
      wait(30_000);
      leave();

      expect(asks.length - before).toBeGreaterThanOrEqual(5);
      expect(asks.length - before).toBeLessThanOrEqual(6);
    }
  });

  test('belongs to the day the device shows, also when its clock is set back over midnight', () => {
    const { wait, periods, screen, moveClock } = openScreen(
      winsToday,
      400 * DAY_MS - 10_000
    );
    const leave = screen.subscribe(() => undefined);
    wait(20_000);
    moveClock(-DAY_MS);
    wait(20_000);
    leave();

    expect(periods).toEqual(['day-399', 'day-400', 'day-399']);
  });
});
