import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import {
  createSpaceAdmissionsInFlight,
  SpaceAdmissionsInFlightContext,
} from '@product/spaces-client/space-admissions-in-flight';
import { SpaceDeviceControlProvider } from '@product/spaces-client/space-device-control-bar';
import {
  type SpaceOpenRoomEntry,
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { useSpaceCaughtUp } from '@product/spaces-client/use-space-room-selector';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createRenderEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const GUEST = '5a1e0000-0000-4000-8000-000000000001';
const SPACE = '5bace000-0000-4000-8000-000000000001';

function changing<T>(first: T) {
  let value = first;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    read: () => value,
    subscribe,
    change: (next: Partial<T>) => {
      value = { ...value, ...next };
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function engineWith(status: ReturnType<typeof changing<SyncEngineStatus>>) {
  return syncEngineDouble({
    watch: watchRows(() => ({
      rows: () => [],
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: status.read,
      subscribe: (listener) =>
        status.subscribe(() => {
          listener(status.read());
        }),
    },
  });
}

function OpenRoom(props: { readonly room: SpaceOpenRoomEntry['room'] }) {
  const setEntry = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      setEntry(SPACE, {
        room,
        admitted: true,
        clientId: 'phone',
        isCurrent: () => true,
      });
    }
  );
  return null;
}

function Playable(props: { readonly seen: boolean[] }): JSX.Element {
  const session = useSpaceSessionStatus();
  const caughtUp = useSpaceCaughtUp();
  const playable = createMemo(() => caughtUp() && session?.checking !== true);
  createRenderEffect(playable, (now) => {
    props.seen.push(now);
  });
  return null;
}

async function guestHostsASpace(origin: 'started here' | 'opened again') {
  const engine = changing<SyncEngineStatus>({
    ...INITIAL_SYNC_STATUS,
    connection: 'idle',
  });
  const connection = changing(OFFLINE_STATUS);
  const news = { sequence: 0 };
  const room = await openSpaceRoom(SPACE, {
    status: readable(connection.read, connection.subscribe),
    diagnostics: { pendingIds: () => [], sequence: () => news.sequence },
  });
  const admissions = createSpaceAdmissionsInFlight();
  if (origin === 'started here') admissions.recordStart(SPACE, 'start');
  const storage = createSecureStorageStore(createInMemorySecureStorage());
  storage.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, GUEST);
  const time = createHarnessClock();
  const seen: boolean[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 757 }}>
        <SecureStorageStoreProvider value={storage}>
          <SyncEngineProvider value={engineWith(engine)}>
            <SpaceAdmissionsInFlightContext value={admissions}>
              <SpaceOpenRoomsStoreProvider>
                <OpenRoom room={room} />
                <SpaceRoomProvider spaceId={SPACE}>
                  <SpaceDeviceControlProvider
                    runsRoom
                    hostName="Alice"
                    hostOffline={false}
                    checking={false}
                  >
                    <Playable seen={seen} />
                  </SpaceDeviceControlProvider>
                </SpaceRoomProvider>
              </SpaceOpenRoomsStoreProvider>
            </SpaceAdmissionsInFlightContext>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return { seen, engine, connection, news };
}

function firstMeetsTheServer({
  engine,
  connection,
  news,
}: Awaited<ReturnType<typeof guestHostsASpace>>): void {
  engine.change({ connection: 'connecting' });
  engine.change({ connection: 'syncing' });
  connection.change({ isConnected: true });
  news.sequence = 3;
  connection.change({ isSynced: true });
  connection.change({ hasRoster: true });
}

// regression: first-puzzle-start-lost-while-a-guest-connects
test('a space a guest just started stays playable while their device first connects', async () => {
  const space = await guestHostsASpace('started here');
  firstMeetsTheServer(space);
  expect(space.seen).toEqual([true]);
});

test('a space started here waits for news like any other once it has met the server', async () => {
  const space = await guestHostsASpace('started here');
  firstMeetsTheServer(space);
  space.connection.change({ isConnected: false, isSynced: false });
  expect(space.seen).toEqual([true, false]);
  space.connection.change({ isConnected: true, isSynced: true });
  expect(space.seen).toEqual([true, false, true]);
});

test('a space the guest did not just start waits until it has caught up', async () => {
  const space = await guestHostsASpace('opened again');
  firstMeetsTheServer(space);
  expect(space.seen).toEqual([true, false, true]);
});
