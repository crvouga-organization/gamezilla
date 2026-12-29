import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { HttpClient } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import type {
  RoomActor,
  RoomCommandPayload,
} from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { spaceClientIsQuiet } from '@product/spaces-client/space-quiet-registry';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { useAnnounceJoinedOnSync } from '@product/spaces-client/use-announce-joined-on-sync';
import {
  SpaceQuietHost,
  useClearSpaceQuiet,
} from '@product/spaces-client/use-space-device-quiet';
import { SpaceQuietRoomAttr } from '@product/spaces-shared/space-quiet';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import { stubAuthPort } from './stub-auth-port';
import { syncEngineDouble, watchRows } from './sync-engine-double';

afterEach(cleanup);

const SPACE_ID = '44444444-4444-4444-8444-444444444444';
const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '99999999-9999-4999-8999-999999999999';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const TWO_MINUTES = 120_000;

const phone: RoomActor = { id: ALICE, clientId: 'phone' };
const computer: RoomActor = { id: ALICE, clientId: 'computer' };
const bob: RoomActor = { id: BOB, clientId: 'bobs-phone' };

const noHttp: HttpClient = {
  fetch: async () => new Response(null, { status: 204 }),
};

async function aliceStored(): Promise<SecureStorageStore> {
  const stored = new Map([
    [LAST_LOCAL_ACCOUNT_ID_KEY, ALICE],
    [DEVICE_ID_KEY, DEVICE_ID],
  ]);
  const storage = new SecureStorageStore({
    getItem: async (key) => stored.get(key) ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  for (const key of stored.keys()) await storage.hydrate(key);
  return storage;
}

function changing<T>(first: T) {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    readable: {
      read: () => value,
      watch: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    become: (next: T): void => {
      value = next;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function inSpace(open: boolean) {
  return syncEngineDouble({
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
    watch: watchRows((query) => ({
      rows: () =>
        open && query.sql.includes('spaces_open_sessions')
          ? [{ space_id: SPACE_ID, device_id: DEVICE_ID }]
          : [],
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
  });
}

type Told = { readonly type: string; readonly payload: unknown };

type Time = ReturnType<typeof createHarnessClock>;

function AliceDevice(props: {
  readonly time: Time;
  readonly storage: SecureStorageStore;
  readonly open: boolean;
  readonly children: JSX.Element;
}) {
  return (
    <ClockProvider clock={props.time.clock} timers={props.time.timers}>
      <IdProvider createId={() => 'an-id'} random={() => 0.5}>
        <SecureStorageStoreProvider value={props.storage}>
          <ConfigServiceProvider
            value={{ getApiUrl: () => 'https://api.example' }}
          >
            <HttpClientProvider value={noHttp}>
              <AuthClientProvider port={stubAuthPort()}>
                <SyncEngineProvider value={inSpace(props.open)}>
                  <SpaceOpenRoomsStoreProvider>
                    {props.children}
                  </SpaceOpenRoomsStoreProvider>
                </SyncEngineProvider>
              </AuthClientProvider>
            </HttpClientProvider>
          </ConfigServiceProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  );
}

function OpenRoom(props: {
  readonly room: Awaited<ReturnType<typeof openSpaceRoom>>;
}) {
  const register = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      register(SPACE_ID, {
        admitted: true,
        room,
        clientId: 'phone',
        isCurrent: () => true,
      });
    }
  );
  return null;
}

async function aliceSpace(options: { readonly open?: boolean } = {}) {
  const time = createHarnessClock({ startMs: 1_000 });
  const storage = await aliceStored();
  const opened = await openSpaceRoom(SPACE_ID, {}, undefined, ALICE);
  const roster = changing<readonly RoomActor[]>([]);
  const status = changing({ ...opened.status.read(), isSynced: false });
  const heard: Told[] = [];
  const command = opened.command.bind(opened);
  const room = Object.assign(opened, {
    roster: roster.readable,
    status: status.readable,
    command: (payload: RoomCommandPayload) => {
      heard.push({ type: payload.type, payload: payload.payload });
      return command(payload);
    },
  });
  let act: () => void = () => undefined;

  function Inside() {
    useAnnounceJoinedOnSync(() => SPACE_ID);
    const clear = useClearSpaceQuiet();
    act = () => clear();
    return null;
  }

  function open() {
    const view = render(() => (
      <AliceDevice time={time} storage={storage} open={options.open ?? true}>
        <OpenRoom room={room} />
        <SpaceRoomProvider spaceId={SPACE_ID}>
          <SpaceQuietHost>
            <Inside />
          </SpaceQuietHost>
        </SpaceRoomProvider>
      </AliceDevice>
    ));
    flush();
    return () => {
      view.unmount();
      flush();
    };
  }

  return {
    open,
    synced: () => status.become({ ...status.readable.read(), isSynced: true }),
    nowHere: (...people: readonly RoomActor[]) => roster.become(people),
    wait: (ms: number) => {
      time.clock.advance(ms);
      flush();
    },
    act: () => {
      act();
      flush();
    },
    heard: (type: string) =>
      heard.filter((told) => told.type.endsWith(type)).map((t) => t.payload),
    marked: () => SpaceQuietRoomAttr.quiet.from(room.state.read()),
  };
}

const IDLE = { clientId: 'phone', quiet: true };
const BACK = { clientId: 'phone', quiet: false };

test('somebody alone goes idle and comes back without a word to the room', async () => {
  const alice = await aliceSpace();
  const close = alice.open();
  alice.nowHere(phone);
  alice.wait(TWO_MINUTES);
  expect(spaceClientIsQuiet('phone')).toBe(true);
  alice.act();
  expect(spaceClientIsQuiet('phone')).toBe(false);
  alice.wait(TWO_MINUTES);
  close();
  expect(alice.heard('mark-quiet')).toEqual([]);
});

test('their own second device is no company', async () => {
  const alice = await aliceSpace();
  alice.open();
  alice.nowHere(phone, computer);
  alice.wait(TWO_MINUTES);
  expect(alice.heard('mark-quiet')).toEqual([]);
});

test('with somebody else there, the room hears of going idle and of coming back', async () => {
  const alice = await aliceSpace();
  alice.open();
  alice.nowHere(phone, bob);
  alice.wait(TWO_MINUTES - 1);
  expect(alice.heard('mark-quiet')).toEqual([]);
  alice.wait(1);
  expect(alice.heard('mark-quiet')).toEqual([IDLE]);
  alice.act();
  expect(alice.heard('mark-quiet')).toEqual([IDLE, BACK]);
});

test('whoever arrives learns at once that the person there is idle', async () => {
  const alice = await aliceSpace();
  alice.open();
  alice.nowHere(phone);
  alice.wait(TWO_MINUTES);
  alice.nowHere(phone, bob);
  expect(alice.heard('mark-quiet')).toEqual([IDLE]);
  expect(alice.marked()).toEqual({ phone: true });
});

test('whoever arrives hears nothing about somebody who is doing something', async () => {
  const alice = await aliceSpace();
  alice.open();
  alice.nowHere(phone);
  alice.nowHere(phone, bob);
  expect(alice.heard('mark-quiet')).toEqual([]);
});

test('an idle mark is taken back even after everybody else has gone', async () => {
  const alice = await aliceSpace();
  alice.open();
  alice.nowHere(phone, bob);
  alice.wait(TWO_MINUTES);
  alice.nowHere(phone);
  alice.act();
  expect(alice.heard('mark-quiet')).toEqual([IDLE, BACK]);
  expect(alice.marked()).toEqual({});
});

test('leaving the space takes the idle mark along', async () => {
  const alice = await aliceSpace();
  const close = alice.open();
  alice.nowHere(phone, bob);
  alice.wait(TWO_MINUTES);
  close();
  expect(alice.marked()).toEqual({});
});

test('joining is announced once, not again at every later visit', async () => {
  const alice = await aliceSpace();
  const close = alice.open();
  expect(alice.heard('announce-member-joined')).toEqual([]);
  alice.synced();
  expect(alice.heard('announce-member-joined')).toEqual([{ memberId: ALICE }]);
  close();
  alice.open();
  expect(alice.heard('announce-member-joined')).toHaveLength(1);
});

test('a space this device has not opened announces nobody', async () => {
  const alice = await aliceSpace({ open: false });
  alice.open();
  alice.synced();
  expect(alice.heard('announce-member-joined')).toEqual([]);
});
