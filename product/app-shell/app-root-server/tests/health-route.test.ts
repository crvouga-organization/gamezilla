import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createHealthApp } from '@product/app-root-server/health-route';

describe('createHealthApp', () => {
  test('serves readiness on both bare and api-prefixed paths', () => {
    const app = createHealthApp(createHarnessClock());
    const paths = app.routes
      .filter((route) => route.method === 'GET')
      .map((route) => route.path);
    expect(paths).toContain('/health/ready');
    expect(paths).toContain('/api/health/ready');
  });
});
