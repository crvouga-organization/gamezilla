import { deferredComponent } from '@platform/async-client/deferred-component';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { HostingAccount } from './hosting-invite';
import { LocalSoloSpacesProvider } from './local-solo-spaces';
import { RoomTransportFactoryProvider } from './room-transport-factory';
import { SpaceOpenRoomsProvider } from './space-open-rooms-context';

const SpacePresenceProbes = deferredComponent(
  () => import('./space-presence-probes'),
  'SpacePresenceProbes',
  { fallback: () => null }
);

const SpaceIdleAutoCloseManager = deferredComponent(
  () => import('./space-idle-auto-close'),
  'SpaceIdleAutoCloseManager',
  { fallback: () => null }
);

export function AppSpaceRoomsProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const dbReady = useLocalDbReady();
  return (
    <RoomTransportFactoryProvider createTransport={env.room}>
      <LocalSoloSpacesProvider>
        <SpaceOpenRoomsProvider>
          <HostingAccount>
            <Show when={dbReady()}>
              <SpacePresenceProbes />
              <SpaceIdleAutoCloseManager />
            </Show>
            {props.children}
          </HostingAccount>
        </SpaceOpenRoomsProvider>
      </LocalSoloSpacesProvider>
    </RoomTransportFactoryProvider>
  );
}
