import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { JSX } from '@solidjs/web';
import { type ParentProps, untrack } from 'solid-js';
import { useOtherDeviceUpdates } from './use-account-revocation';
import { useFreshAuthToken } from './use-fresh-auth-token';

/**
 * Signing in can upgrade the guest's existing account without replacing its
 * SQLite file or remounting the engine. Refetch its scopes with the new
 * session capability so guest snapshots cannot remain indefinitely.
 */
export function AuthSyncBridge(
  props: ParentProps<{ readonly serverDemand?: ServerDemand | undefined }>
): JSX.Element {
  const token = useFreshAuthToken();
  const engine = useSyncEngineInstance();
  const log = useLogger('auth-sync');
  const demand = untrack(() => props.serverDemand);
  if (demand) useOtherDeviceUpdates(token, demand);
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
