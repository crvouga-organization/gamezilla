import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';
import { useFreshAuthToken } from './use-fresh-auth-token';

/**
 * Signing in can upgrade the guest's existing account without replacing its
 * SQLite file or remounting the engine. Refetch its scopes with the new
 * session capability so guest snapshots cannot remain indefinitely.
 */
export function AuthSyncBridge(props: ParentProps): JSX.Element {
  const token = useFreshAuthToken();
  const engine = useSyncEngineInstance();
  const log = useLogger('auth-sync');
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
