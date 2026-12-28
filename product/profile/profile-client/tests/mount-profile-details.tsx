import { mock } from 'bun:test';
import { setupI18n } from '@lingui/core';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@platform/secure-storage-client/solid';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type {
  SyncEngine,
  WatchSubscription,
} from '@platform/sync-engine-client/sync-engine-port';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { GeolocationPort } from '@product/app-env-client/client-env';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import {
  ProfileDetailsEditor,
  ProfileDetailsScreen,
} from '@product/profile-client/profile-details-screen';
import { render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import { STILL_CLOCK } from './still-clock';

type Row = Readonly<Record<string, unknown>>;
type StoreArg = Parameters<typeof createSecureStorageStore>[0];

export const OWNER_ID = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
const DESKTOP = { width: 1280, height: 800 };

const DETAIL_ROW_KEYS = [
  'owner_id',
  'city',
  'region',
  'country',
  'timezone',
  'latitude_micros',
  'longitude_micros',
  'play_style',
] as const;

const ROUTER: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function isDetailRowsOf<T extends Row>(
  rows: readonly Row[]
): rows is readonly T[] {
  return rows.every((row) => DETAIL_ROW_KEYS.every((key) => key in row));
}

function memoryStore(initial: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial));
  const storage: StoreArg = {
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => {
      map.set(key, value);
    },
    deleteItem: async (key) => {
      map.delete(key);
    },
    peekItem: (key) => map.get(key) ?? null,
  };
  return createSecureStorageStore(storage);
}

function detailsSyncEngine(initial: Row, hydrated: boolean) {
  let row = initial;
  const listeners = new Set<() => void>();
  const watch: SyncEngine['watch'] = <T extends Row>(
    _query: Parameters<SyncEngine['watch']>[0]
  ): WatchSubscription<readonly T[]> => ({
    getSnapshot: () => {
      const rows = [row];
      if (!isDetailRowsOf<T>(rows)) {
        throw new TypeError('expected profile_details row shape');
      }
      return rows;
    },
    getHydrated: () => hydrated,
    subscribe: (notify) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  });
  return {
    engine: fakeSyncEngine({ watch }),
    publish(next: Row) {
      hydrated = true;
      row = next;
      for (const notify of listeners) notify();
      flush();
    },
  };
}

function captureMutationClient() {
  const calls: { readonly name: string; readonly args: unknown }[] = [];
  const client: MutationClient = {
    query: async () => [],
    mutate: async (mutation, args) => {
      calls.push({ name: mutation.name, args });
      return {
        ok: true,
        mutationId: '00000000-0000-0000-0000-000000000001',
      };
    },
    drain: async () => undefined,
  };
  return { client, calls };
}

export async function mountDetailsScreen(
  row: Row,
  hydrated = true,
  geolocation?: GeolocationPort,
  timers: ClockContextValue['timers'] = STILL_CLOCK.timers
) {
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: OWNER_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const { engine, publish } = detailsSyncEngine(row, hydrated);
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const { client, calls } = captureMutationClient();
  const replace = mock(ROUTER.replace);

  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={STILL_CLOCK.clock} timers={timers}>
        <TaskContext
          viewport={DESKTOP}
          destination={{ ...ROUTER, replace }}
          collection={DESKTOP}
        >
          <SecureStorageStoreProvider value={store}>
            <SyncEngineProvider value={engine}>
              <MutationClientContext value={client}>
                {geolocation ? (
                  <ProfileDetailsEditor geolocation={geolocation} />
                ) : (
                  <ProfileDetailsScreen />
                )}
              </MutationClientContext>
            </SyncEngineProvider>
          </SecureStorageStoreProvider>
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));

  return { calls, publish, i18n, store, client, replace };
}

export const blank = {
  owner_id: OWNER_ID,
  city: null,
  region: null,
  country: null,
  timezone: null,
  latitude_micros: null,
  longitude_micros: null,
  play_style: null,
};
