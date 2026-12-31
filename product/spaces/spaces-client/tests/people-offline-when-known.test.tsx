import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import type { RoomActor } from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { SpaceMemberRoster } from '@product/spaces-client/space-member-roster';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import { fakeMutationClient } from './solo-space-doubles';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const SPACE = '5bace000-0000-4000-8000-000000000001';
const HOST = '5a1e0000-0000-4000-8000-000000000001';
const ME = '5a1e0000-0000-4000-8000-000000000002';
const FRIEND = '5a1e0000-0000-4000-8000-000000000003';

const HERE: readonly RoomActor[] = [
  { id: HOST, clientId: 'host-device' },
  { id: ME, clientId: 'this-device' },
];

function changing<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    watch(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function connection() {
  const online = changing(true);
  const live = changing(true);
  const roster = changing(HERE);
  return { online, live, roster };
}

type Connection = ReturnType<typeof connection>;
type Room = SpaceOpenRoomEntry['room'];

function roomOver({ live, roster }: Connection): Promise<Room> {
  const state = {
    ...SpaceMembersRoomAttr.seats({
      [ME]: { joinedAt: '2026-11-29T12:00:00.000Z' },
    }),
  };
  return openSpaceRoom(SPACE, {
    state: readable(
      () => state,
      () => () => {}
    ),
    roster: readable(roster.read, roster.watch),
    status: readable(
      () => ({
        ...OFFLINE_STATUS,
        isConnected: live.read(),
        isSynced: live.read(),
        hasRoster: live.read(),
      }),
      live.watch
    ),
  });
}

function localData({ online }: Connection): SyncEngine {
  const status = () => ({
    ...INITIAL_SYNC_STATUS,
    hasEverSynced: true,
    online: online.read(),
  });
  return syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () =>
        /FROM spaces\b/.test(query.sql) ? [{ host_member_id: HOST }] : [],
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: status,
      subscribe: (listener) => online.watch(() => listener(status())),
    },
  });
}

function HeldRoom(props: { readonly room: Room }): JSX.Element {
  const setEntry = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      setEntry(SPACE, {
        room,
        admitted: true,
        clientId: 'this-device',
        isCurrent: () => true,
      });
      return () => setEntry(SPACE, null);
    }
  );
  return null;
}

async function peopleOn(device: Connection): Promise<void> {
  const room = await roomOver(device);
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(ME),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <IdProvider createId={() => ME} random={() => 0.5}>
          <SecureStorageStoreProvider value={store}>
            <SyncEngineProvider value={localData(device)}>
              <ModerationProvider rules={shippedModerationRules()}>
                <SpaceOpenRoomsStoreProvider>
                  <HeldRoom room={room} />
                  <SpaceRoomProvider spaceId={SPACE}>
                    <MutationClientContext value={fakeMutationClient().client}>
                      <SpaceMemberRoster
                        spaceId={SPACE}
                        visible
                        hostId={HOST}
                        accessPeople={[HOST, ME, FRIEND].map((id) => ({
                          id,
                          name:
                            id === HOST ? 'Hana' : id === ME ? 'Mo' : 'Finn',
                          avatarConfig: null,
                          bot: false,
                        }))}
                      />
                    </MutationClientContext>
                  </SpaceRoomProvider>
                </SpaceOpenRoomsStoreProvider>
              </ModerationProvider>
            </SyncEngineProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  ));
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
}

function said() {
  const about = (id: string) => {
    const text = screen.getByTestId(Handles.spaceMemberRow(id)).textContent;
    return ['Offline', '–', '1 device'].filter((word) => text.includes(word));
  };
  return { host: about(HOST), me: about(ME), friend: about(FRIEND) };
}

const EVERYONE_KNOWN = {
  host: ['1 device'],
  me: ['1 device'],
  friend: ['Offline'],
};

// regression: space-people-all-offline-without-connection
test('a phone that lost its own connection does not call everybody else offline', async () => {
  const device = connection();
  await peopleOn(device);
  expect(said()).toEqual(EVERYONE_KNOWN);

  device.live.set(false);
  expect(said()).toEqual({ host: ['–'], me: ['–'], friend: ['–'] });

  device.online.set(false);
  expect(said()).toEqual({ host: ['–'], me: ['Offline'], friend: ['–'] });

  device.online.set(true);
  device.live.set(true);
  expect(said()).toEqual(EVERYONE_KNOWN);
});

test('a guest whose host is away is not told that they and the others are offline', async () => {
  const device = connection();
  await peopleOn(device);

  device.roster.set([]);
  expect(said()).toEqual({
    host: ['Offline'],
    me: ['1 device'],
    friend: ['–'],
  });
});
