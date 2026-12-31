import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AppLifecycleProvider,
  type AppLifecycleProviderProps,
} from '@platform/device-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import type { ClientTransport } from '@platform/room-shared/transport';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  AppGamesProvider,
  type GameRegistrySource,
} from '@product/spaces-client/games-provider';
import { RoomTransportFactoryProvider } from '@product/spaces-client/room-transport-factory';
import type { JSX } from '@solidjs/web';
import type { ComponentProps } from 'solid-js';

export const SPACE_ID = '33333333-3333-4333-8333-333333333333';
export const USER_ID = '11111111-1111-4111-8111-111111111111';
export const DEVICE_ID = '22222222-2222-4222-8222-222222222222';

const ALWAYS_ON_LIFECYCLE: AppLifecycleProviderProps['value'] = {
  isForeground: () => true,
  isOnline: () => true,
  subscribe: () => () => undefined,
};

function stubTransport(): ClientTransport {
  return {
    isConnected: false,
    connect: () => undefined,
    sendJson: () => undefined,
    subscribe: () => () => undefined,
    onHandlers: () => () => undefined,
    destroy: () => undefined,
  };
}

function stubAuthPort(): ComponentProps<typeof AuthClientProvider>['port'] {
  const noop = () => Promise.resolve();
  return {
    provider: 'test',
    session: {
      getSnapshot: () => ({ isHydrated: true, session: null, error: null }),
      subscribe: () => () => undefined,
      refresh: noop,
    },
    signIn: noop,
    requestEmailLink: noop,
    signInWithEmailLink: noop,
    signOut: noop,
    signOutEverywhere: noop,
    listIdentities: () => Promise.resolve([]),
    prepareLink: noop,
    linkProvider: noop,
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: noop,
    getFreshToken: () => Promise.resolve(null),
  };
}

function signedInStorageStore(): SecureStorageStore {
  return new SecureStorageStore({
    getItem: (key) => {
      if (key === LAST_LOCAL_ACCOUNT_ID_KEY) return Promise.resolve(USER_ID);
      if (key === DEVICE_ID_KEY) return Promise.resolve(DEVICE_ID);
      return Promise.resolve(null);
    },
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
}

export function OpenRoomsProviders(props: {
  readonly engine: SyncEngine;
  readonly registry?: GameRegistrySource;
  readonly createId: () => string;
  readonly onTransport: (clientId: string) => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const time = createHarnessClock();
  const store = signedInStorageStore();

  return (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={props.createId} random={() => 0.5}>
        <LoggerProvider
          value={createLogger({ name: 'test', now: time.clock.now })}
        >
          <KvProvider value={new KvImplInMemory()}>
            <AppLifecycleProvider value={ALWAYS_ON_LIFECYCLE}>
              <SecureStorageStoreProvider value={store}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'https://api.example' }}
                >
                  <AuthClientProvider port={stubAuthPort()}>
                    <SyncEngineProvider value={props.engine}>
                      <RoomTransportFactoryProvider
                        createTransport={(args) => {
                          props.onTransport(args.clientId);
                          return stubTransport();
                        }}
                      >
                        <AppGamesProvider
                          registry={
                            props.registry ?? { games: [], clients: [] }
                          }
                        >
                          {props.children}
                        </AppGamesProvider>
                      </RoomTransportFactoryProvider>
                    </SyncEngineProvider>
                  </AuthClientProvider>
                </ConfigServiceProvider>
              </SecureStorageStoreProvider>
            </AppLifecycleProvider>
          </KvProvider>
        </LoggerProvider>
      </IdProvider>
    </ClockProvider>
  );
}
