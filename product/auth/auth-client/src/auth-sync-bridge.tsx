import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useLogger } from '@platform/logger-client/solid';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { JSX } from '@solidjs/web';
import type { Accessor, ParentProps } from 'solid-js';
import { useCurrentAccountId } from './use-current-account-id';
import { useDeviceId } from './use-device-id';
import { useFreshAuthToken } from './use-fresh-auth-token';

function useOtherDeviceUpdates(
  token: Accessor<string | null>,
  demand: ServerDemand
): void {
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  const { paintReady } = useSyncEngine();
  const account = useCurrentAccountId();
  const device = useDeviceId();
  const others = createQuery(
    () => sql<{ device_id: string }>`
      SELECT device_id FROM auth_account_devices
      WHERE user_id = ${account()} AND device_id <> ${device()} AND deleted_at IS NULL
      LIMIT 1
    `
  );
  // Another device can revoke this session while no live screen is open.
  createSteadyEffect(
    () =>
      token() !== null &&
      available() &&
      paintReady() &&
      account() !== null &&
      device().length > 0 &&
      others.rows().length > 0,
    (needed) => {
      if (needed) return demand.holdLiveSocket('other-account-device');
    }
  );
}

/**
 * Signing in can upgrade the guest's existing account without replacing its
 * SQLite file or remounting the engine. Refetch its scopes with the new
 * session capability so guest snapshots cannot remain indefinitely.
 */
export function AuthSyncBridge(
  props: ParentProps<{ readonly serverDemand?: ServerDemand | undefined }>
): JSX.Element {
  const token = useFreshAuthToken();
  const engine = useSyncEngine();
  const log = useLogger('auth-sync');
  if (props.serverDemand) useOtherDeviceUpdates(token, props.serverDemand);
  createSteadyEffect(
    () => token(),
    () => {
      void engine.refreshQueries().catch((error: unknown) =>
        log.error('session query refresh failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      );
    },
    { defer: true }
  );
  return <>{props.children}</>;
}
