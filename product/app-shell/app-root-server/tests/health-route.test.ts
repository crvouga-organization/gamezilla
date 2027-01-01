import { describe, expect, test } from 'bun:test';
import { createHealthApp } from '../src/health-route.ts';

const deps = {
  clock: { now: () => 1_700_000_000_000 },
  timers: {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  },
};

describe('createHealthApp', () => {
  test('serves readiness on both bare and api-prefixed paths', () => {
    const app = createHealthApp(deps);
    const paths = app.routes
      .filter((route) => route.method === 'GET')
      .map((route) => route.path);
    expect(paths).toContain('/health/ready');
    expect(paths).toContain('/api/health/ready');
  });
});
