import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import type { RoomActor } from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { useSpaceParticipants } from '@product/spaces-client/space-presence-strip';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { useOpenSpacePresence } from '@product/spaces-client/use-open-space-presence';
import { useSpaceDeviceControl } from '@product/spaces-client/use-space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { cleanup } from '@solidjs/testing-library';
import { createEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const HOST = '5a1e0000-0000-4000-8000-000000000071';
const GUEST = '5a1e0000-0000-4000-8000-000000000072';
const SPACE = '5bace000-0000-4000-8000-000000000071';
const HOST_HERE: RoomActor = { id: HOST, clientId: 'host-device' };
const GUEST_HERE: RoomActor = { id: GUEST, clientId: 'guest-device' };

function changing<T>(first: T) {
  const listeners = new Set<() => void>();
  let value = first;
  return {
    reading: readable(
      () => value,
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }
    ),
    set: (next: T): void => {
      value = next;
      for (const listener of [...listeners]) listener();
      flush();
    },
  };
}

function seatsOf(...ids: readonly string[]) {
  const joinedAt = '2026-12-28T12:00:00.000Z';
  return {
    ...SpaceMembersRoomAttr.hostMemberId(HOST),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(ids.map((id) => [id, { joinedAt }]))
    ),
  };
}

function rowsOnDevice(query: Sql<unknown>): readonly Record<string, unknown>[] {
  if (/FROM spaces\b/.test(query.sql))
    return [{ id: SPACE, host_member_id: HOST, value: HOST }];
  if (/FROM profile\b/.test(query.sql) && query.values.includes(GUEST))
    return [{ id: GUEST, username: 'robin_42' }];
  return [];
}

const deviceData = () =>
  syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => rowsOnDevice(query),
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

async function storageOf(viewer: string) {
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(viewer),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  return store;
}

async function roomOf(first: {
  readonly here: readonly RoomActor[];
  readonly joined: readonly string[];
}) {
  const roster = changing(first.here);
  const state = changing(seatsOf(...first.joined));
  const online = { isConnected: true, isSynced: true, hasRoster: true };
  const room = await openSpaceRoom(SPACE, {
    roster: roster.reading,
    state: state.reading,
    status: changing({ ...OFFLINE_STATUS, ...online }).reading,
  });
  return { room, roster, state };
}

function usePeopleSeen() {
  const control = useSpaceDeviceControl();
  const participants = useSpaceParticipants();
  const presence = useOpenSpacePresence(() => SPACE);
  return () => ({
    counted: participants().length,
    listed: presence.people().length,
    disconnected: control.offlineGuests(),
  });
}

async function hostedSpace(
  first: Parameters<typeof roomOf>[0],
  viewer: RoomActor = HOST_HERE,
  device = deviceData()
) {
  const time = createHarnessClock();
  const store = await storageOf(viewer.id);
  const { room, roster, state } = await roomOf(first);
  let read = (): object => ({});
  function Space() {
    const seen = usePeopleSeen();
    createEffect(seen, () => undefined);
    read = seen;
    return null;
  }
  function Held() {
    const setEntry = useSpaceOpenRoomsRegistry();
    createEffect(
      () => viewer.clientId,
      (clientId) => {
        const isCurrent = () => true;
        setEntry(SPACE, { room, admitted: true, clientId, isCurrent });
      }
    );
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => viewer.id} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={device}>
            <ModerationProvider rules={shippedModerationRules()}>
              <SpaceOpenRoomsStoreProvider>
                <Held />
                <SpaceRoomProvider spaceId={SPACE}>
                  <Space />
                </SpaceRoomProvider>
              </SpaceOpenRoomsStoreProvider>
            </ModerationProvider>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  return {
    seen: () => read(),
    connected: (...people: readonly RoomActor[]) => roster.set(people),
    seated: (...ids: readonly string[]) => state.set(seatsOf(...ids)),
    pass: (ms: number): void => {
      time.clock.advance(ms);
      flush();
    },
  };
}

const ALONE = { counted: 1, listed: 1, disconnected: '' };
const TOGETHER = { counted: 2, listed: 2, disconnected: '' };
const GUEST_MISSED = { counted: 1, listed: 1, disconnected: 'robin_42' };

test('a guest sees both players while the roster requests only the host profile', async () => {
  const device = deviceData();
  const requests = spyOn(device, 'subscribeQuery');
  const space = await hostedSpace(
    { here: [HOST_HERE, GUEST_HERE], joined: [HOST, GUEST] },
    GUEST_HERE,
    device
  );
  expect(space.seen()).toEqual(TOGETHER);
  const profiles = requests.mock.calls
    .filter(([name]) => name === 'profilesByIds')
    .map(([, params]) => params);
  expect(profiles).toEqual([{ ids: [HOST] }]);
});

// regression: guest-called-disconnected-while-joining
test('a guest who has just joined is not called disconnected while their connection opens', async () => {
  const space = await hostedSpace({ here: [HOST_HERE], joined: [HOST] });
  expect(space.seen()).toEqual(ALONE);
  space.seated(HOST, GUEST);
  expect(space.seen()).toEqual(ALONE);
  space.pass(4_999);
  expect(space.seen()).toEqual(ALONE);
  space.connected(HOST_HERE, GUEST_HERE);
  expect(space.seen()).toEqual(TOGETHER);
});

test('a guest who reloads the page stays counted and is not called disconnected', async () => {
  const space = await hostedSpace({
    here: [HOST_HERE, GUEST_HERE],
    joined: [HOST, GUEST],
  });
  for (const away of [450, 4_999]) {
    space.connected(HOST_HERE);
    expect(space.seen()).toEqual(TOGETHER);
    space.pass(away);
    expect(space.seen()).toEqual(TOGETHER);
    space.connected(HOST_HERE, { id: GUEST, clientId: `after-${away}` });
    expect(space.seen()).toEqual(TOGETHER);
  }
});

test('a guest who stays away is named as disconnected and no longer counted, until they return', async () => {
  const space = await hostedSpace({
    here: [HOST_HERE, GUEST_HERE],
    joined: [HOST, GUEST],
  });
  space.connected(HOST_HERE);
  space.pass(5_000);
  expect(space.seen()).toEqual(GUEST_MISSED);
  space.connected(HOST_HERE, GUEST_HERE);
  expect(space.seen()).toEqual(TOGETHER);
});

test('a guest who leaves is gone at once', async () => {
  const space = await hostedSpace({
    here: [HOST_HERE, GUEST_HERE],
    joined: [HOST, GUEST],
  });
  space.connected(HOST_HERE);
  space.seated(HOST);
  expect(space.seen()).toEqual(ALONE);
  space.pass(5_000);
  expect(space.seen()).toEqual(ALONE);
});

test('a guest who was away before the space opened here is never counted', async () => {
  const space = await hostedSpace({ here: [HOST_HERE], joined: [HOST, GUEST] });
  expect(space.seen()).toEqual(ALONE);
  space.pass(5_000);
  expect(space.seen()).toEqual(GUEST_MISSED);
});

test('a guest keeps counting the host for the two seconds before the host is called offline', async () => {
  const space = await hostedSpace(
    { here: [HOST_HERE, GUEST_HERE], joined: [HOST, GUEST] },
    GUEST_HERE
  );
  space.connected(GUEST_HERE);
  space.pass(1_999);
  expect(space.seen()).toEqual(TOGETHER);
  space.pass(1);
  expect(space.seen()).toEqual({ counted: 0, listed: 0, disconnected: '' });
});
