import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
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
  return (
    <RoomTransportFactoryProvider createTransport={env.room}>
      <SpaceOpenRoomsProvider>
        <HostingAccount>
          <SpacePresenceProbes />
          {props.children}
        </HostingAccount>
      </SpaceOpenRoomsProvider>
    </RoomTransportFactoryProvider>
  );
}
