import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createCachedDailyLimit } from '@pkgs/feedback-server-ts/cached-daily-limit';
import {
  DAILY_BUG_REPORT_LIMIT,
  type DailyBugReportLimit,
} from '@pkgs/feedback-shared-ts/bug-report';

function requestWith(authorization?: string, deviceId?: string): Request {
  const headers: Record<string, string> = {};
  if (authorization) headers['Authorization'] = authorization;
  if (deviceId) headers['x-anon-id'] = deviceId;
  return new Request('https://api.example/api/bug-reports', {
    method: 'POST',
    headers,
  });
}

test('caches verified daily limits per env scope and expires them after TTL', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const scopeA = {};
  const scopeB = {};
  let lookups = 0;
  const resolverA = createCachedDailyLimit({
    scope: scopeA,
    now: () => clock.now(),
    timers,
    timeoutMs: 8_000,
    ttlMs: 60_000,
    lookup: () =>
      new Promise((resolve) => {
        lookups++;
        resolve(null);
      }),
  });
  const resolverB = createCachedDailyLimit({
    scope: scopeB,
    now: () => clock.now(),
    timers,
    timeoutMs: 8_000,
    ttlMs: 60_000,
    lookup: () =>
      new Promise((resolve) => {
        lookups++;
        resolve(100);
      }),
  });

  const req = requestWith('Bearer token-1', 'device-1');
  expect(await resolverA(req)).toBeNull();
  expect(await resolverA(req)).toBeNull();
  expect(lookups).toBe(1);

  expect(await resolverB(req)).toBe(100);
  expect(lookups).toBe(2);

  clock.advance(60_001);
  expect(await resolverA(req)).toBeNull();
  expect(lookups).toBe(3);
});

test('does not cache unknown limits and returns guest limit immediately when unauthenticated', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const scope = {};
  let nextLimit: DailyBugReportLimit = 'unknown';
  let lookups = 0;
  const background: Promise<unknown>[] = [];
  const resolver = createCachedDailyLimit({
    scope,
    now: () => clock.now(),
    timers,
    timeoutMs: 8_000,
    waitUntil: (work) => background.push(work),
    lookup: () =>
      new Promise((resolve) => {
        lookups++;
        resolve(nextLimit);
      }),
  });

  expect(await resolver(requestWith())).toBe(DAILY_BUG_REPORT_LIMIT);
  expect(lookups).toBe(0);

  const req = requestWith('Bearer token-2', 'device-2');
  expect(await resolver(req)).toBe('unknown');
  expect(lookups).toBe(1);

  nextLimit = null;
  expect(await resolver(req)).toBeNull();
  expect(lookups).toBe(2);
  expect(await resolver(req)).toBeNull();
  expect(lookups).toBe(2);
  await Promise.all(background);
});
