import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@platform/room-client/room-clients-context';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { IdProvider } from '@platform/uuid-client/solid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
import { useSpaceActivity } from '@product/spaces-client/use-space-activity-pill';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import type {
  SpaceFeedEvent,
  SpaceFeedItem,
} from '@product/spaces-shared/space-feed';
import { cleanup } from '@solidjs/testing-library';
import { createEffect, createSignal, flush } from 'solid-js';
import { syncEngineDouble, watchRows } from './sync-engine-double';

afterEach(cleanup);

const ME = '5a1e0000-0000-4000-8000-000000000061';
const AVERY = '5a1e0000-0000-4000-8000-000000000062';
const MORGAN = '5a1e0000-0000-4000-8000-000000000063';
const SERVICE = 'room-service';

function entry(
  seq: number,
  event: SpaceFeedEvent,
  actorId: string = SERVICE
): SpaceFeedItem {
  return { id: `${String(seq)}:0`, seq, at: seq * 1000, actorId, event };
}

const iJoined = entry(1, { kind: 'joined', personId: ME });
const morganJoined = entry(2, { kind: 'joined', personId: MORGAN });

function profilesOnDevice() {
  const names = new Map([[AVERY, 'avery']]);
  const listeners = new Set<() => void>();
  const asked = new Set<unknown>();
  return {
    asked,
    engine: syncEngineDouble({
      watch: watchRows((query) => ({
        hydrated: () => true,
        rows: () =>
          [...names]
            .filter(([id]) => query.values.includes(id))
            .map(([id, username]) => ({ id, username })),
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      })),
      subscribeQuery: (_name, params) => {
        for (const ids of Object.values(params ?? {}))
          for (const id of Array.isArray(ids) ? ids : []) asked.add(id);
        return {
          unsubscribe: () => undefined,
          waitForFirstSync: async () => undefined,
        };
      },
    }),
    arrives: (id: string, username: string): void => {
      names.set(id, username);
      for (const listener of [...listeners]) listener();
      flush();
    },
  };
}

function syncedRoom(): AnyRoomClient {
  const fixed = () => () => undefined;
  const status = { ...OFFLINE_STATUS, isConnected: true, isSynced: true };
  return {
    state: readable(() => ({}), fixed),
    status: readable(() => status, fixed),
    roster: readable(() => [], fixed),
    history: readable(() => [], fixed),
    command: () => {
      throw new Error('Reading the activity must not send a command');
    },
  };
}

async function storageOfMe() {
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(ME),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  return store;
}

async function openSpace(first: readonly SpaceFeedItem[] = [iJoined]) {
  const time = createHarnessClock();
  const device = profilesOnDevice();
  const store = await storageOfMe();
  const rooms = new Map([[SPACE_ROOM_NAME, syncedRoom()]]);
  const [items, setItems] = createSignal(first);
  const [open, setOpen] = createSignal(false);
  const said: (string | null)[] = [];
  let describe: ReturnType<typeof useSpaceActivity>['describe'] | undefined;
  function Page() {
    const space = useSpaceActivity(items, open);
    describe = space.describe;
    createEffect(
      () => space.activity()?.text ?? null,
      (text) => {
        if (said.at(-1) !== text) said.push(text);
      }
    );
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => ME} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={device.engine}>
            <ModerationProvider rules={shippedModerationRules()}>
              <GamesRegistryProvider value={[]}>
                <RoomClientsProvider rooms={rooms}>
                  <Page />
                </RoomClientsProvider>
              </GamesRegistryProvider>
            </ModerationProvider>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  return {
    device,
    said,
    happens: (item: SpaceFeedItem): void => {
      setItems((before) => [...before, item]);
      flush();
    },
    pass: (ms: number): void => {
      time.clock.advance(ms);
      flush();
    },
    readActivity: (): (string | undefined)[] => {
      setOpen(true);
      flush();
      return items().map((item) => describe?.(item).text);
    },
  };
}

// regression: nameless-people-in-space-activity
test('somebody whose name is not on this device is called someone until it is', async () => {
  const space = await openSpace([
    iJoined,
    morganJoined,
    entry(3, { kind: 'removed', personId: MORGAN, byId: AVERY }),
  ]);
  expect(space.readActivity()).toEqual([
    'You joined',
    'Someone joined',
    'avery removed someone',
  ]);
  expect(space.device.asked).toEqual(new Set([ME, AVERY, MORGAN]));
  space.device.arrives(MORGAN, 'morgan');
  expect(space.readActivity()).toEqual([
    'You joined',
    'morgan joined',
    'avery removed morgan',
  ]);
});

test('an arrival is said once, with the name, when the name is a moment late', async () => {
  const space = await openSpace();
  space.happens(morganJoined);
  space.pass(120);
  expect(space.said).toEqual([null]);
  space.device.arrives(MORGAN, 'morgan');
  expect(space.said).toEqual([null, 'morgan joined']);
  space.pass(5_000);
  expect(space.said).toEqual([null, 'morgan joined', null]);
});

test('an arrival whose name takes longer is said after a second, and named once it is known', async () => {
  const space = await openSpace();
  space.happens(morganJoined);
  space.pass(999);
  expect(space.said).toEqual([null]);
  space.pass(1);
  expect(space.said).toEqual([null, 'Someone joined']);
  space.device.arrives(MORGAN, 'morgan');
  expect(space.said).toEqual([null, 'Someone joined', 'morgan joined']);
});

test('what needs no name is said at once', async () => {
  const space = await openSpace();
  space.happens(entry(2, { kind: 'game-started' }, AVERY));
  expect(space.said).toEqual([null, 'The game started']);
});
