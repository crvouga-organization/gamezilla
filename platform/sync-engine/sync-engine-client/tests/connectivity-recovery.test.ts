import { expect, test } from 'bun:test';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createLocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import { bindSyncConnectivity } from '../src/local-sync-engine-services';

test('backgrounding the app tells recovery observation to drop its in-flight timing', () => {
  const control = createControllableLifecycle();
  const events: string[] = [];
  const dispose = bindSyncConnectivity(
    control.lifecycle,
    createLocalSyncStatusStore(),
    {
      observe: (online) => events.push(online ? 'online' : 'offline'),
      backgrounded: () => events.push('backgrounded'),
    }
  );
  control.setForeground(false);
  control.setOnline(false);
  control.setOnline(true);
  control.setForeground(true);
  expect(events).toEqual(['backgrounded', 'offline', 'online']);
  dispose();
});
