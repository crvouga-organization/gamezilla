import { expect, test } from 'bun:test';
import { mountProductApp } from '@apps/api/product-server-mount';
import type { FeatureFlagOverrides } from '@product/app-config-shared/feature-flags';
import { mountedEnv, noRooms } from './mounted-api.fixture';

async function pushSetupWith(featureFlags: FeatureFlagOverrides) {
  const { servers } = await mountProductApp({
    serverEnv: { ...mountedEnv(), featureFlags },
    billing: null,
    rooms: noRooms,
  });
  return servers.queryRunners['pushSetup']?.run?.(
    {
      db: { query: async () => [] },
      env: {
        actorId: 'bob',
        deviceId: 'phone',
        accountId: 'bob',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    {}
  );
}

test.each([
  ['nobody has switched it on', {}],
  ['it is switched off', { push_notifications: false }],
])('offers no notices outside the app while %s', async (_why, flags) => {
  expect(await pushSetupWith(flags)).toEqual({
    serverKey: null,
    endpoint: null,
    turnedOn: false,
  });
});

test('offers them once the owner switches it on', async () => {
  expect(await pushSetupWith({ push_notifications: true })).toEqual({
    serverKey: expect.stringMatching(/^[A-Za-z0-9_-]{87}$/),
    endpoint: null,
    turnedOn: false,
  });
});
