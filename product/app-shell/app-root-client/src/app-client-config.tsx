import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { createOriginAvailabilitySnapshot } from '@platform/http-context-client/solid';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import {
  ClientConfigContext,
  useClientConfig,
} from '@product/app-config-client/use-client-config';
import { useLiveSocketNeeded } from '@product/app-env-client/server-need';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { AppSignInCapabilities } from './app-sign-in-capabilities';
import { useLocalIdentity } from './identity-context';

function useUpdateCheckOnReconnect(): void {
  const engine = useSyncEngineInstance();
  const lifecycle = useAppLifecycle();
  const { sessionToken } = useLocalIdentity();
  const origin = createOriginAvailabilitySnapshot();
  const online = createSubscriptionSignal({
    getSnapshot: lifecycle.isOnline,
    subscribe: lifecycle.subscribe,
  });
  let pending = false;
  createSteadyEffect(
    () => ({
      authenticated: sessionToken() !== null,
      connected: online(),
      reachable: origin().phase === 'available',
    }),
    ({ authenticated, connected, reachable }) => {
      if (!authenticated || !connected) {
        pending = authenticated && !connected;
        return;
      }
      if (!pending || !reachable) return;
      pending = false;
      const check = engine.subscribeQuery(
        'clientConfig',
        {},
        { asksAgain: true }
      );
      return () => check.unsubscribe();
    }
  );
}

/**
 * Live push needs the synced live-update URL, which a fresh install / account DB
 * does not have when its engine connects. Attach push only once it hydrates
 * and an active screen holds a live-socket reference.
 */
export function AppClientConfig(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = useSyncEngineInstance();
  const clientConfig = useClientConfig();
  useUpdateCheckOnReconnect();
  const liveSocketNeeded = useLiveSocketNeeded();
  const pubsubUrl = createMemo(
    () => clientConfig.config().pubsub_url?.trim() ?? ''
  );
  createSteadyEffect(
    () => pubsubUrl().length > 0 && liveSocketNeeded(),
    (shouldAttach) => {
      if (shouldAttach) engine.ensurePush();
    }
  );
  return (
    <ClientConfigContext value={{ engine, state: clientConfig }}>
      <AppSignInCapabilities>{props.children}</AppSignInCapabilities>
    </ClientConfigContext>
  );
}
