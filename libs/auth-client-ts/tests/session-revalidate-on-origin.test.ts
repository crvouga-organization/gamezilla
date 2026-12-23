import { expect, test } from 'bun:test';
import { originRevalidate } from '@libs/auth-client-ts/session-revalidate-on-origin';

// regression: reconnect-rechecks-session
test('a session recheck is armed only by an outage', () => {
  expect(
    originRevalidate({ sawUnavailable: false, phase: 'available' })
  ).toEqual({
    sawUnavailable: false,
    revalidate: false,
  });
  expect(originRevalidate({ sawUnavailable: false, phase: 'probing' })).toEqual(
    {
      sawUnavailable: false,
      revalidate: false,
    }
  );
  const down = originRevalidate({
    sawUnavailable: false,
    phase: 'unavailable',
  });
  expect(down).toEqual({ sawUnavailable: true, revalidate: false });
  expect(
    originRevalidate({ sawUnavailable: down.sawUnavailable, phase: 'probing' })
  ).toEqual({
    sawUnavailable: true,
    revalidate: false,
  });
  expect(
    originRevalidate({ sawUnavailable: true, phase: 'available' })
  ).toEqual({
    sawUnavailable: false,
    revalidate: true,
  });
});
