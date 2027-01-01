import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { Accessor } from 'solid-js';
import { useCurrentAccountId } from './use-current-account-id';
import { useDeviceId } from './use-device-id';

function useAvailable(): Accessor<boolean> {
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  const { paintReady } = useSyncEngine();
  return () => available() && paintReady();
}

export function useOtherDeviceUpdates(
  token: Accessor<string | null>,
  demand: ServerDemand
): void {
  const available = useAvailable();
  const account = useCurrentAccountId();
  const device = useDeviceId();
  const others = createQuery(
    () => sql<{ device_id: string }>`
      SELECT device_id FROM auth_account_devices
      WHERE user_id = ${account()} AND device_id <> ${device()} AND deleted_at IS NULL
      ORDER BY id LIMIT 1
    `
  );
  createSteadyEffect(
    () =>
      token() !== null &&
      available() &&
      account() !== null &&
      device().length > 0 &&
      !others.isLoading() &&
      others.rows().length > 0,
    (needed) =>
      needed ? demand.holdLiveSocket('other-account-device') : undefined
  );
}

export function useAccountDeviceCatchUp(signedIn: Accessor<boolean>): void {
  const sync = useSyncEngine();
  const active = useScreenActive();
  const available = useAvailable();
  createSteadyEffect(
    () => ({ viewing: active() && available(), signedIn: signedIn() }),
    ({ viewing, signedIn }, previous) => {
      if (!viewing || !signedIn || previous?.viewing) return;
      const list = sync.subscribeQuery(
        'ownAccountDevices',
        {},
        { asksAgain: true }
      );
      return () => list.unsubscribe();
    }
  );
}
