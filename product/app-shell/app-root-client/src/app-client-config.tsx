import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import {
  ClientConfigContext,
  useClientConfig,
} from '@product/app-config-client/use-client-config';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { AppSignInCapabilities } from './app-sign-in-capabilities';

/**
 * Live push needs the synced live-update URL, which a fresh install / account DB
 * does not have when its engine connects. Attach push once it hydrates.
 */
export function AppClientConfig(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = useSyncEngineInstance();
  const clientConfig = useClientConfig();
  const pubsubUrl = createMemo(
    () => clientConfig.config().pubsub_url?.trim() ?? ''
  );
  createSteadyEffect(
    () => pubsubUrl().length > 0,
    (hydrated) => {
      if (hydrated) engine.ensurePush();
    }
  );
  return (
    <ClientConfigContext value={{ engine, state: clientConfig }}>
      <AppSignInCapabilities>{props.children}</AppSignInCapabilities>
    </ClientConfigContext>
  );
}
