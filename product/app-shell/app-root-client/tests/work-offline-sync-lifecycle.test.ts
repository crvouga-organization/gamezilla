import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { AppLifecycleEvent } from '@platform/sync-engine-shared/app-lifecycle';
import { createOfflineClientEnv } from '@product/app-root-client/offline-client-env';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { createAppSyncLifecycle } from '@product/app-root-shared/app-sync-lifecycle';
import { clientEnvDouble } from './client-env-double';
import { silentOfflineLogger } from './offline-test-logger';

// regression: work-offline-online-only-action-refused-locally
test('choosing Work offline takes the sync engine offline at once, and Work online brings it back', async () => {
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  const { env } = createOfflineClientEnv(clientEnvDouble(), offline);
  const lifecycle = createAppSyncLifecycle(env.network);
  const events: AppLifecycleEvent[] = [];
  lifecycle.subscribe((event) => events.push(event));
  expect(lifecycle.isOnline()).toBe(true);

  offline.setOffline(true);
  expect(lifecycle.isOnline()).toBe(false);
  expect(events).toEqual(['offline']);

  offline.setOffline(false);
  expect(lifecycle.isOnline()).toBe(true);
  expect(events).toEqual(['offline', 'online']);
});
