import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  ROOM_ERROR_TYPE,
  type RoomCommandPayload,
} from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { GameVisit } from '@product/space-ui-client/testing';
import { SpaceDeviceControlProvider } from '@product/spaces-client/space-device-control-bar';
import {
  type SpaceOpenRoomEntry,
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import {
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const PLAYER = '5a1e0000-0000-4000-8000-000000000001';
const SPACE = '5bace000-0000-4000-8000-000000000001';

type Room = SpaceOpenRoomEntry['room'];

const always = <T,>(value: T) =>
  readable(
    () => value,
    () => () => {}
  );

function onlineEngine(): SyncEngine {
  return syncEngineDouble({
    watch: watchRows(() => ({
      rows: () => [],
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: true,
      }),
      subscribe: () => () => undefined,
    },
  });
}

function LaptopRoom(props: { readonly room: Room }): JSX.Element {
  const setEntry = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      setEntry(SPACE, {
        room,
        admitted: true,
        clientId: 'laptop',
        isCurrent: () => true,
      });
    }
  );
  return null;
}

async function openOnLaptop(room: Room): Promise<void> {
  const storage = new SecureStorageStore({
    getItem: () => Promise.resolve(PLAYER),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  await storage.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 1200, height: 800 }}>
        <IdProvider createId={() => 'id'} random={() => 0.5}>
          <SecureStorageStoreProvider value={storage}>
            <SyncEngineProvider value={onlineEngine()}>
              <ModerationProvider rules={shippedModerationRules()}>
                <SpaceOpenRoomsStoreProvider>
                  <LaptopRoom room={room} />
                  <SpaceRoomProvider spaceId={SPACE}>
                    <SpaceDeviceControlProvider
                      runsRoom={false}
                      hostName="Alice"
                      hostOffline={false}
                      checking={false}
                    >
                      <GameVisit
                        members={() => {}}
                        back={() => {}}
                        leave={() => {}}
                      >
                        <SampleAction>Move</SampleAction>
                      </GameVisit>
                    </SpaceDeviceControlProvider>
                  </SpaceRoomProvider>
                </SpaceOpenRoomsStoreProvider>
              </ModerationProvider>
            </SyncEngineProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
}

// regression: take-over-does-nothing
test('taking over asks the space even while its list of devices misses this one', async () => {
  const asked: RoomCommandPayload[] = [];
  const room = await openSpaceRoom(SPACE, {
    roster: always([{ id: PLAYER, clientId: 'phone' }]),
    status: always({
      ...OFFLINE_STATUS,
      isConnected: true,
      isSynced: true,
      hasRoster: true,
    }),
    state: always({
      ...SpaceDeviceControlAttr.initialized([PLAYER]),
      ...SpaceDeviceControlAttr.controls({
        [PLAYER]: { clientId: 'phone', token: 'first' },
      }),
    }),
    command: (payload) => {
      asked.push(payload);
      return {
        id: 'claim',
        error: null,
        wait: () =>
          Promise.resolve({
            kind: 'refused',
            source: 'server',
            error: {
              type: ROOM_ERROR_TYPE.unauthorized,
              reason: 'device must belong to the connected member',
            },
          }),
      };
    },
  });
  await openOnLaptop(room);
  fireEvent.click(
    screen.getByRole('button', { name: 'Take over on this device' })
  );
  flush();
  expect(asked).toEqual([
    UseSpaceDevice({ clientId: 'laptop', expectedToken: 'first' }),
  ]);
  expect(
    await screen.findByText('Couldn’t switch devices. Try again.')
  ).toBeTruthy();
  room.close();
});
