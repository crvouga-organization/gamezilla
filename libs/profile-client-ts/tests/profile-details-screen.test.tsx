import { afterEach, expect, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { ProfileDetailsScreen } from '@libs/profile-client-ts/profile-details-screen';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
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
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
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

function detailsSyncEngine(row: Row): SyncEngine {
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
    getHydrated: () => true,
    subscribe: () => () => undefined,
  });
  return fakeSyncEngine({ watch });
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

async function mountDetailsScreen(row: Row) {
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: OWNER_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const engine = detailsSyncEngine(row);
  const { client, calls } = captureMutationClient();

  renderWithI18n(() => (
    <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
      <TaskContext viewport={DESKTOP} destination={ROUTER} collection={DESKTOP}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={engine}>
            <MutationClientContext value={client}>
              <ProfileDetailsScreen />
            </MutationClientContext>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </TaskContext>
    </ClockProvider>
  ));

  return { calls };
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
