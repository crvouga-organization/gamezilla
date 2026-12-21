import { expect, test } from 'bun:test';
import { bugReportOrigins } from '@apps/product-api-ts/bug-report-origins';
import { createBugReportHttpApp } from '@pkgs/feedback-server-ts/bug-report-http-app';

const API = 'https://api.example.app';

// regression: feedback-refused-from-mobile-app
test('the iOS and Android apps may send bug reports', async () => {
  const allowedOrigins = bugReportOrigins(
    { WEB_CLIENT_ORIGIN: 'https://example.app' },
    API
  );
  expect(allowedOrigins).toContain('https://example.app');
  expect(allowedOrigins).toContain('capacitor://localhost');
  expect(allowedOrigins).toContain('https://localhost');
  const app = createBugReportHttpApp({
    store: {
      records: {
        find: () => Promise.resolve(null),
        countOnDay: () => Promise.resolve({ fromDevice: 0, total: 0 }),
        record: () => Promise.resolve({ id: 'issue' }),
        check: () => Promise.resolve(undefined),
      },
      attachments: {
        put: () => Promise.resolve(undefined),
        get: () => Promise.resolve(null),
        check: () => Promise.resolve(undefined),
      },
    },
    clock: { now: () => 0 },
    allowedOrigins,
  });
  for (const origin of ['capacitor://localhost', 'https://localhost']) {
    const response = await app(
      new Request(`${API}/api/bug-reports`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      })
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
  }
});
