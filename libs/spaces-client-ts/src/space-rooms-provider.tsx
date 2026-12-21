import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { HostingAccount } from './hosting-invite';
import { RoomTransportFactoryProvider } from './room-transport-factory';
import { SpaceOpenRoomsProvider } from './space-open-rooms-context';

const SpacePresenceProbes = deferredComponent(
  () => import('./space-presence-probes'),
  'SpacePresenceProbes',
  { fallback: () => null }
);

export function AppSpaceRoomsProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const dbReady = useLocalDbReady();
  return (
    <RoomTransportFactoryProvider createTransport={env.room}>
      <SpaceOpenRoomsProvider>
        <HostingAccount>
          <Show when={dbReady()}>
            <SpacePresenceProbes />
          </Show>
          {props.children}
        </HostingAccount>
      </SpaceOpenRoomsProvider>
    </RoomTransportFactoryProvider>
  );
}
