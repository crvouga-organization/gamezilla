// @io-wall-ok network timers
import { expect, test } from 'bun:test';
import { apiHealthy, matchesLaunch } from './dev-reuse-health';
import { DEVELOPMENT_PLAN as plan } from './development-readiness-fixture';

test('reuse requires the default stack and respects explicit ports', () => {
  expect(matchesLaunch(plan, undefined)).toBe(true);
  expect(matchesLaunch(plan, '5428')).toBe(true);
  expect(matchesLaunch(plan, '5800')).toBe(false);
  for (const override of [
    { productionDatabase: true },
    { frozenWeb: true },
    { testHooks: true },
    { keepData: false },
    { apiNodes: 1 },
  ]) {
    expect(
      matchesLaunch(
        { ...plan, options: { ...plan.options, ...override } },
        undefined
      )
    ).toBe(false);
  }
});

test('reuse rejects endpoints outside the planned loopback ports', () => {
  expect(
    matchesLaunch({ ...plan, webOrigin: 'http://example.org' }, undefined)
  ).toBe(false);
  expect(
    matchesLaunch({ ...plan, apiOrigin: 'http://127.0.0.1:1' }, undefined)
  ).toBe(false);
});

test('the web port must return API health, even when the SPA fallback answers 200', async () => {
  const replies = [
    new Response('<html>app</html>'),
    Response.json({ status: 'unavailable' }),
    Response.json({ status: 'ok' }, { status: 503 }),
    Response.json({ status: 'ok' }),
  ];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname !== '/api/health')
        return new Response(null, { status: 404 });
      return replies.shift() ?? new Response(null, { status: 500 });
    },
  });
  try {
    for (const expected of [false, false, false, true]) {
      expect(
        await apiHealthy(server.url.origin, AbortSignal.timeout(2000))
      ).toBe(expected);
    }
  } finally {
    await server.stop(true);
  }
});
