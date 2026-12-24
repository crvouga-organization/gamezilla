import { useLogger } from '@platform/logger-client/solid';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { JSX } from '@solidjs/web';
import { createEffect, type ParentProps } from 'solid-js';
import {
  initialPushReconnectState,
  nextPushReconnectState,
  triggerImmediateSessionRevalidation,
} from './session-invalidation';
import { useCurrentAccountId } from './use-current-account-id';
import { useFreshAuthToken } from './use-fresh-auth-token';

/**
 * Signing in can upgrade the guest's existing account without replacing its
 * SQLite file or remounting the engine. Refetch its scopes with the new
 * session capability so guest snapshots cannot remain indefinitely.
 */
export function AuthSyncBridge(props: ParentProps): JSX.Element {
  const token = useFreshAuthToken();
  const accountId = useCurrentAccountId();
  const engine = useSyncEngineInstance();
  const log = useLogger('auth-sync');
  createEffect(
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
  createEffect(
    () => token() !== null,
    (signedIn) => {
      if (!signedIn) return;
      let reconnect = initialPushReconnectState(engine.status.getSnapshot());
      return engine.status.subscribe((status) => {
        const next = nextPushReconnectState(reconnect, status);
        reconnect = next.state;
        if (!next.revalidate) return;
        const id = accountId();
        triggerImmediateSessionRevalidation({
          reason: 'push_reconnect',
          ...(id === null ? {} : { accountId: id }),
        });
      });
    }
  );
  return <>{props.children}</>;
}
