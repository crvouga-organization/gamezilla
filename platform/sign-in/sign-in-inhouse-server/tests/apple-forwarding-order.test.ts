import { expect, test } from 'bun:test';
import { APPLIED, danaAtApple } from './apple-notice-fixture';
import type { Fabric } from './email-link-fixture';
import { FABRICS } from './email-link-fixture';

const MINUTE_MS = 60_000;

type Forwarding = 'email-enabled' | 'email-disabled';

async function hiddenAddress(fabric: Fabric) {
  const { clock, arrives, method, ...dana } = await danaAtApple(fabric);
  clock.advance(60 * MINUTE_MS);
  const seen = { notices: 0 };
  return {
    ...dana,
    nowMs: clock.now(),
    arrives: async (type: Forwarding, eventTime: unknown): Promise<unknown> => {
      seen.notices += 1;
      clock.advance(1000);
      return await arrives(`notice-${String(seen.notices)}`, {
        type,
        event_time: eventTime,
      });
    },
    forwards: async (): Promise<boolean | undefined> =>
      (await method())?.emailForwarding,
  };
}

test.each(FABRICS)(
  'the first notice about mail forwarding counts, whenever it happened (%s)',
  async (fabric) => {
    await using dana = await hiddenAddress(fabric);
    expect(await dana.forwards()).toBe(true);
    const aYearAgo = dana.nowMs - 365 * 24 * 60 * MINUTE_MS;
    expect(await dana.arrives('email-disabled', aYearAgo)).toEqual(APPLIED);
    expect(await dana.forwards()).toBe(false);
  }
);

test.each(FABRICS)(
  'a newer notice about mail forwarding replaces an older one (%s)',
  async (fabric) => {
    await using dana = await hiddenAddress(fabric);
    await dana.arrives('email-disabled', dana.nowMs - 2 * MINUTE_MS);
    await dana.arrives('email-enabled', dana.nowMs - MINUTE_MS);
    expect(await dana.forwards()).toBe(true);
  }
);

test.each(FABRICS)(
  'an older notice about mail forwarding that arrives late changes nothing (%s)',
  async (fabric) => {
    await using dana = await hiddenAddress(fabric);
    const { nowMs } = dana;
    await dana.arrives('email-disabled', nowMs - 3 * MINUTE_MS);
    const late = await dana.arrives('email-enabled', nowMs - 4 * MINUTE_MS);
    expect(late).toEqual(APPLIED);
    expect(await dana.forwards()).toBe(false);
    await dana.arrives('email-enabled', nowMs - MINUTE_MS);
    await dana.arrives('email-disabled', nowMs - 2 * MINUTE_MS);
    expect(await dana.forwards()).toBe(true);
  }
);

test.each(FABRICS)(
  'times in seconds, as Apple documents them, are put in order too (%s)',
  async (fabric) => {
    await using dana = await hiddenAddress(fabric);
    const nowS = Math.floor(dana.nowMs / 1000);
    await dana.arrives('email-disabled', dana.nowMs - MINUTE_MS);
    await dana.arrives('email-enabled', nowS - 120);
    expect(await dana.forwards()).toBe(false);
    await dana.arrives('email-enabled', nowS - 30);
    expect(await dana.forwards()).toBe(true);
  }
);

const UNREADABLE: readonly (readonly [string, unknown])[] = [
  ['missing', undefined],
  ['empty', null],
  ['a text', 'yesterday'],
  ['negative', -1],
  ['far in the future', 1e300],
];

test.each(
  FABRICS.flatMap((fabric) =>
    UNREADABLE.map(([what, time]) => [fabric, what, time] as const)
  )
)(
  'a notice counts from its arrival when its time cannot be used (%s, %s)',
  async (fabric, _what, eventTime) => {
    await using dana = await hiddenAddress(fabric);
    expect(await dana.arrives('email-disabled', eventTime)).toEqual(APPLIED);
    expect(await dana.forwards()).toBe(false);
    await dana.arrives('email-enabled', dana.nowMs - MINUTE_MS);
    expect(await dana.forwards()).toBe(false);
    await dana.arrives('email-enabled', dana.nowMs + MINUTE_MS);
    expect(await dana.forwards()).toBe(true);
  }
);
