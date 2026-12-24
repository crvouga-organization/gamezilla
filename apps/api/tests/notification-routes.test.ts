import { expect, test } from 'bun:test';
import { auditNotificationRoutes } from '@platform/notification-adapter-shared/notification-route';
import { mountedApi } from './mounted-api.fixture';

const audit = auditNotificationRoutes((await mountedApi()).routes);

test('every provider notification the API mounts goes through the notification port', () => {
  expect(audit.violations).toEqual([]);
});

test('each notification names its reconcile entry point and source capabilities', () => {
  expect(
    audit.declared.map(({ method, path, declaration }) => ({
      method,
      path,
      kind: declaration.kind,
      source:
        declaration.kind === 'notification' ? declaration.source.kind : null,
    }))
  ).toEqual([
    {
      method: 'GET',
      path: '/api/rewards/callback',
      kind: 'notification',
      source: 'push-only',
    },
    {
      method: 'POST',
      path: '/api/billing/callback/:provider',
      kind: 'notification',
      source: 'authoritative',
    },
  ]);
});
