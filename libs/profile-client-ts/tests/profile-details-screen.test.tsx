import { afterEach, expect, test } from 'bun:test';
import type { GeolocationPort } from '@libs/app-env-client-ts/client-env';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import {
  ProfileDetailsEditor,
  ProfileDetailsScreen,
} from '@libs/profile-client-ts/profile-details-screen';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@pkgs/secure-storage-root-client-ts/solid';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type {
  SyncEngine,
  WatchSubscription,
} from '@pkgs/sync-engine-client-ts/sync-engine-port';
import type { AppRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

type Row = Readonly<Record<string, unknown>>;
type StoreArg = Parameters<typeof createSecureStorageStore>[0];

const OWNER_ID = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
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

const STILL_CLOCK = {
  clock: { now: () => Date.parse('2024-01-01T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

function isDetailRowsOf<T extends Row>(
  rows: readonly Row[]
): rows is readonly T[] {
  return rows.every((row) => DETAIL_ROW_KEYS.every((key) => key in row));
}

function memoryStore(initial: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial));
  const storage: StoreArg = {
    getItem: (key) =>
      new Promise((resolve) => {
        resolve(map.get(key) ?? null);
      }),
    setItem: (key, value) =>
      new Promise<void>((resolve) => {
        map.set(key, value);

        resolve();
      }),
    deleteItem: (key) =>
      new Promise<void>((resolve) => {
        map.delete(key);

        resolve();
      }),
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
    query: () => Promise.resolve([]),
    mutate: async (mutation, args) => {
      calls.push({ name: mutation.name, args });
      return {
        ok: true,
        mutationId: '00000000-0000-0000-0000-000000000001',
      };
    },
    drain: () => Promise.resolve(undefined),
  };
  return { client, calls };
}

async function mountDetailsScreen(
  row: Row,
  hydrated = true,
  geolocation?: GeolocationPort
) {
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: OWNER_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const { engine, publish } = detailsSyncEngine(row, hydrated);
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const { client, calls } = captureMutationClient();

  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
        <TaskContext
          viewport={DESKTOP}
          destination={ROUTER}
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

  return { calls, publish, i18n, store };
}

test('rehydrates coordinates-only profile details and preserves them on save', async () => {
  const { calls } = await mountDetailsScreen({
    id: OWNER_ID,
    owner_id: OWNER_ID,
    city: null,
    region: null,
    country: null,
    timezone: 'America/Los_Angeles',
    latitude_micros: 45_517_000,
    longitude_micros: -122_650_000,
    play_style: null,
    created_at: null,
    updated_at: null,
    deleted_at: null,
  });

  await waitFor(() => {
    expect(
      screen.getByRole('button', { name: 'Stop using my location' })
    ).toBeDefined();
  });

  screen.getByTestId('profile-details-save').click();

  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toEqual({
    name: 'updateProfileDetails',
    args: {
      city: null,
      region: null,
      country: null,
      timezone: 'America/Los_Angeles',
      latitudeMicros: 45_517_000,
      longitudeMicros: -122_650_000,
      playStyle: null,
    },
  });
});

test('rehydrates region-only profile details and preserves region on save', async () => {
  const { calls } = await mountDetailsScreen({
    id: OWNER_ID,
    owner_id: OWNER_ID,
    city: null,
    region: 'Oregon',
    country: null,
    timezone: null,
    latitude_micros: null,
    longitude_micros: null,
    play_style: null,
    created_at: null,
    updated_at: null,
    deleted_at: null,
  });

  await waitFor(() => {
    const region = screen.getByTestId('profile-region-input');
    const input =
      region instanceof HTMLInputElement
        ? region
        : region.querySelector('input');
    expect(input?.value).toBe('Oregon');
  });

  screen.getByTestId('profile-details-save').click();

  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]?.args).toMatchObject({
    city: null,
    region: 'Oregon',
    country: null,
    latitudeMicros: null,
    longitudeMicros: null,
    playStyle: null,
  });
});

const blank = {
  owner_id: OWNER_ID,
  city: null,
  region: null,
  country: null,
  timezone: null,
  latitude_micros: null,
  longitude_micros: null,
  play_style: null,
};

test('a late profile snapshot fills untouched fields and keeps local edits', async () => {
  const { calls, publish } = await mountDetailsScreen(blank);
  const field = screen.getByTestId('profile-city-input');
  const city =
    field instanceof HTMLInputElement ? field : field.querySelector('input');
  if (!city) throw new Error('city input missing');
  fireEvent.input(city, { target: { value: 'Portland' } });
  flush();
  publish({ ...blank, city: 'Eugene', region: 'Oregon' });
  await waitFor(() => expect(city.value).toBe('Portland'));
  screen.getByTestId('profile-details-save').click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({ city: 'Portland', region: 'Oregon' })
  );
});

test('changing language updates both profile actions without remounting', async () => {
  const { i18n } = await mountDetailsScreen(blank, true, {
    getCurrentPosition: () => Promise.reject(new Error('unused')),
  });
  expect(screen.getByRole('button', { name: 'Save details' })).toBeTruthy();
  i18n.loadAndActivate({
    locale: 'fr',
    messages: { XoFjKH: ['Enregistrer'], lIngw8: ['Localiser'] },
  });
  flush();
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Localiser' })).toBeTruthy();
});

test('a partial draft cannot erase unseen values while the profile is loading', async () => {
  const { calls, publish } = await mountDetailsScreen(blank, false);
  screen.getByTestId('profile-details-save').click();
  flush();
  expect(calls).toHaveLength(0);
  publish({ ...blank, latitude_micros: 1200000, longitude_micros: 3400000 });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Stop using my location' })
    ).toBeTruthy()
  );
  screen.getByTestId('profile-details-save').click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({
      latitudeMicros: 1200000,
      longitudeMicros: 3400000,
    })
  );
});

test.each([true, false])(
  'location completion respects a late timezone and clear=%s',
  async (clear) => {
    const position = Promise.withResolvers<{
      latitude: number;
      longitude: number;
    }>();
    const geo = { getCurrentPosition: () => position.promise };
    const initial = {
      ...blank,
      latitude_micros: 4000000,
      longitude_micros: 6000000,
    };
    const { calls, publish } = await mountDetailsScreen(initial, true, geo);
    screen.getByTestId('profile-use-geolocation').click();
    flush();
    publish({ ...initial, timezone: 'Pacific/Auckland' });
    if (clear)
      screen.getByRole('button', { name: 'Stop using my location' }).click();
    position.resolve({ latitude: 1, longitude: 2 });
    await position.promise;
    flush();
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: clear ? 'Use current location' : 'Update location',
        })
      ).toBeTruthy()
    );
    screen.getByTestId('profile-details-save').click();
    await waitFor(() =>
      expect(calls[0]?.args).toMatchObject({
        timezone: 'Pacific/Auckland',
        latitudeMicros: clear ? null : 1000000,
        longitudeMicros: clear ? null : 2000000,
      })
    );
  }
);

test('an account change retires the previous draft before the next save', async () => {
  const { store, publish, calls } = await mountDetailsScreen(blank);
  const field = screen.getByTestId('profile-city-input');
  const city =
    field instanceof HTMLInputElement ? field : field.querySelector('input');
  if (!city) throw new Error('missing city');
  fireEvent.input(city, { target: { value: 'Portland' } });
  flush();
  const other = '88ec5255-3ed5-4d8c-9ad9-bd183cb34448';
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, other);
  flush();
  publish({ ...blank, owner_id: other, city: 'Seattle' });
  await waitFor(() => expect(screen.getByDisplayValue('Seattle')).toBeTruthy());
  screen.getByTestId('profile-details-save').click();
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({ city: 'Seattle' })
  );
});

test('saved coordinates can be removed on a device without location access', async () => {
  const { calls } = await mountDetailsScreen({
    ...blank,
    latitude_micros: 4000000,
    longitude_micros: 6000000,
  });
  const stop = await screen.findByRole('button', {
    name: 'Stop using my location',
  });
  expect(screen.queryByTestId('profile-use-geolocation')).toBeNull();
  fireEvent.click(stop);
  flush();
  expect(screen.getByTestId('profile-nearby-unsupported')).toBeTruthy();
  fireEvent.click(screen.getByTestId('profile-details-save'));
  await waitFor(() =>
    expect(calls[0]?.args).toMatchObject({
      latitudeMicros: null,
      longitudeMicros: null,
    })
  );
});
