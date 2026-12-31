import { afterEach, expect, spyOn, test } from 'bun:test';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@platform/room-client/room-clients-context';
import type { Sql } from '@platform/sql-shared/sql';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  type AccountDeviceView,
  accountDeviceViewOf,
} from '@product/auth-client/account-device-view';
import * as accountDevices from '@product/auth-client/use-account-devices';
import * as user from '@product/auth-client/use-current-user';
import { GameSessionSeatsNote } from '@product/game-session-client/game-session-seats-note';
import {
  BOT_GAME_SESSION_SIDE,
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { pendingSyncEngine } from './synced-clock-fixture';

afterEach(cleanup);

const PLAYING: GameSession = {
  ...newGameSession({ id: 'game', creator: 'alice', position: 'race' }),
  black: { kind: 'person', person: 'bob' },
  status: 'active',
};

const UNDER_WAY = {
  spaceId: 'space',
  gameSessionId: 'game',
  people: ['alice', 'bob'],
  underWay: true,
};

const OVER = { ...UNDER_WAY, underWay: false };

const AGAINST_BOT: GameSession = {
  ...PLAYING,
  black: BOT_GAME_SESSION_SIDE,
};

const ALONE = { ...UNDER_WAY, people: ['alice'] };

const DEVICE = {
  id: 'device',
  created_at: null,
  platform: null,
  os_name: null,
  os_version: null,
  device_model_name: null,
  device_brand: null,
  device_name: null,
  app_version: null,
  app_build_number: null,
  user_agent: null,
  first_seen_at: null,
  last_seen_at: null,
};

type SeatRow = {
  readonly game_session_id: string;
  readonly under_way: boolean;
  readonly updated_at: string;
};

const SEATED: SeatRow = {
  game_session_id: 'game',
  under_way: true,
  updated_at: '2027-01-05T12:00:00.000Z',
};
const FREE: SeatRow = { ...SEATED, under_way: false };

function moved(revision: number): GameSessions {
  return { current: { ...PLAYING, revision }, history: [] };
}

function over(game: GameSession): GameSessions {
  return { current: { ...game, status: 'completed' }, history: [] };
}

function changing<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const source = readable(
    () => value,
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  );
  const set = (next: T): void => {
    value = next;
    for (const listener of listeners) listener();
    flush();
  };
  return { source, set };
}

function roomOf(state: AnyRoomClient['state']): AnyRoomClient {
  return {
    state,
    status: changing({
      ...OFFLINE_STATUS,
      isConnected: true,
      isSynced: true,
      hasSyncedState: true,
    }).source,
    history: changing([]).source,
    roster: changing([]).source,
    command: () => {
      throw new Error('a seats note sends no room command');
    },
  };
}

function writesTo(sent: unknown[]): MutationClient {
  return {
    query: async () => [],
    mutate: async (_mutation, args) => {
      sent.push(args);
      return { ok: true, mutationId: String(sent.length) };
    },
    drain: async () => undefined,
  };
}

type Scene = {
  readonly games?: GameSessions;
  readonly told?: SeatRow;
  readonly devices?: number;
};

function signedInAs(me: string, devices: number) {
  const device: AccountDeviceView = accountDeviceViewOf(DEVICE, {
    currentDeviceId: 'device',
    hasSession: true,
    sessionExpiresAt: null,
  });
  const identity = spyOn(user, 'useMyId').mockReturnValue(() => me);
  const owned = spyOn(accountDevices, 'useAccountDevices').mockReturnValue({
    devices: () => Array.from({ length: devices }, () => device),
    isLoading: () => false,
  });
  return {
    [Symbol.dispose]: () => {
      identity.mockRestore();
      owned.mockRestore();
    },
  };
}

type Changing<T> = ReturnType<typeof changing<T>>;

function deviceData(
  rows: Changing<readonly SeatRow[]>,
  online: Changing<typeof INITIAL_SYNC_STATUS>
) {
  return Object.assign(pendingSyncEngine(), {
    watch: (query: Sql<unknown>) => ({
      getSnapshot: () =>
        query.sql.includes('chess_game_session_seats')
          ? rows.source.read()
          : [],
      getHydrated: () => true,
      subscribe: (listener: () => void) => rows.source.watch(listener),
    }),
    status: {
      getSnapshot: () => online.source.read(),
      subscribe: (listener: () => void) => online.source.watch(listener),
    },
  });
}

function screenThatHides() {
  const visible = changing(true);
  return {
    visible,
    visibility: {
      isVisible: () => visible.source.read(),
      subscribe: (listener: () => void) => visible.source.watch(listener),
    },
  };
}

function openSpace(
  me: string,
  { games: first = moved(0), told, devices = 1 }: Scene = {}
) {
  const time = createHarnessClock();
  const sent: unknown[] = [];
  const games = changing(GameSessionsAttr(first));
  const rows = changing<readonly SeatRow[]>(told === undefined ? [] : [told]);
  const rooms = new Map([[SPACE_ROOM_NAME, roomOf(games.source)]]);
  const [inSpace, setInSpace] = createSignal(true);
  const online = changing({ ...INITIAL_SYNC_STATUS, online: true });
  const { visible, visibility } = screenThatHides();
  const identity = signedInAs(me, devices);
  const finish = observeSolidDiagnostics();
  render(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility}
    >
      <SyncEngineProvider value={deviceData(rows, online)}>
        <MutationClientContext value={writesTo(sent)}>
          <SpaceOpenRoomsStoreProvider>
            <SpaceRoomProvider spaceId="space">
              <RoomClientsProvider rooms={rooms}>
                <Show when={inSpace()}>
                  <GameSessionSeatsNote />
                </Show>
              </RoomClientsProvider>
            </SpaceRoomProvider>
          </SpaceOpenRoomsStoreProvider>
        </MutationClientContext>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
  return {
    sent,
    wait: (ms: number) => {
      time.clock.advance(ms);
      flush();
    },
    change: (next: GameSessions) => games.set(GameSessionsAttr(next)),
    hear: (row: SeatRow) => rows.set([row]),
    show: (shown: boolean) => visible.set(shown),
    connect: (connected: boolean) =>
      online.set({ ...INITIAL_SYNC_STATUS, online: connected }),
    leave: () => {
      setInSpace(false);
      flush();
    },
    [Symbol.dispose]: () => {
      cleanup();
      identity[Symbol.dispose]();
      finish();
    },
  };
}

test('the first seated person tells once who is playing', () => {
  using space = openSpace('alice');
  expect(space.sent).toEqual([]);
  space.wait(1_000);
  expect(space.sent).toEqual([UNDER_WAY]);
  space.change(moved(1));
  space.wait(10_000);
  expect(space.sent).toHaveLength(1);
});

test('the second seated person tells it only when nobody else has', () => {
  using space = openSpace('bob');
  space.wait(3_000);
  space.change(moved(1));
  space.wait(1_900);
  expect(space.sent).toEqual([]);
  space.wait(100);
  expect(space.sent).toEqual([UNDER_WAY]);
});

test('the second seated person says nothing once the first one has told', () => {
  using space = openSpace('bob');
  space.wait(2_000);
  space.hear(SEATED);
  space.wait(60_000);
  expect(space.sent).toEqual([]);
});

// regression: quickly-ended-game-lists-unsaved-changes
test('a game that ends during the pause is never told as still being played', () => {
  using space = openSpace('bob');
  space.wait(1_000);
  space.change({
    current: null,
    history: [{ ...PLAYING, status: 'cancelled' }],
  });
  space.wait(60_000);
  expect(space.sent).toEqual([]);
});

test('a finished game frees everybody it was told to seat, and is told once', () => {
  using space = openSpace('alice', { told: SEATED });
  space.wait(10_000);
  expect(space.sent).toEqual([]);
  space.change(over(PLAYING));
  space.wait(1_000);
  expect(space.sent).toEqual([OVER]);
  space.hear(FREE);
  space.wait(60_000);
  expect(space.sent).toHaveLength(1);
});

test('opening a space with a finished game tells nothing', () => {
  using space = openSpace('alice', { games: over(PLAYING), told: FREE });
  space.wait(60_000);
  expect(space.sent).toEqual([]);
});

test('a finished game that was never told is told once, so that it is kept', () => {
  using space = openSpace('alice', { games: over(PLAYING) });
  space.wait(1_000);
  expect(space.sent).toEqual([OVER]);
  space.wait(60_000);
  expect(space.sent).toHaveLength(1);
});

test('a game that ended while everybody was away is told by the first who returns', () => {
  using space = openSpace('bob', { games: over(PLAYING), told: SEATED });
  space.wait(4_900);
  expect(space.sent).toEqual([]);
  space.wait(100);
  expect(space.sent).toEqual([OVER]);
});

test('somebody watching tells that the game they saw is over', () => {
  using space = openSpace('carol');
  space.wait(60_000);
  expect(space.sent).toEqual([]);
  space.change(over(PLAYING));
  space.wait(5_000);
  expect(space.sent).toEqual([OVER]);
});

test('a game against the computer is told to nobody from beginning to end', () => {
  using space = openSpace('alice', {
    games: { current: AGAINST_BOT, history: [] },
  });
  space.wait(60_000);
  space.show(false);
  space.show(true);
  space.change(over(AGAINST_BOT));
  space.wait(60_000);
  space.leave();
  expect(space.sent).toEqual([]);
});

test('with a second device, putting the app away tells that device where the game is', () => {
  using space = openSpace('alice', {
    games: { current: AGAINST_BOT, history: [] },
    devices: 2,
  });
  space.wait(60_000);
  expect(space.sent).toEqual([]);
  space.show(false);
  expect(space.sent).toEqual([ALONE]);
  space.hear(SEATED);
  space.show(true);
  space.show(false);
  space.show(true);
  expect(space.sent).toHaveLength(1);
  space.change(over(AGAINST_BOT));
  space.wait(1_000);
  expect(space.sent).toEqual([ALONE, { ...ALONE, underWay: false }]);
});

test('with a second device, leaving the space tells that device where the game is', () => {
  using space = openSpace('alice', {
    games: { current: AGAINST_BOT, history: [] },
    devices: 2,
  });
  space.wait(60_000);
  space.leave();
  expect(space.sent).toEqual([ALONE]);
});

test('leaving during the pause tells nothing any more', () => {
  using space = openSpace('bob');
  space.wait(500);
  space.leave();
  space.wait(60_000);
  expect(space.sent).toEqual([]);
});

test('leaving right after a game tells at once that it is over', () => {
  using space = openSpace('alice', { told: SEATED });
  space.change(over(PLAYING));
  space.wait(500);
  space.leave();
  expect(space.sent).toEqual([OVER]);
});

test('losing the connection during the pause tells it after the connection is back', () => {
  using space = openSpace('bob');
  space.wait(500);
  space.connect(false);
  space.wait(60_000);
  expect(space.sent).toEqual([]);
  space.connect(true);
  space.wait(5_000);
  expect(space.sent).toEqual([UNDER_WAY]);
});

test('the first player reports a completed shared game before navigating away', () => {
  using space = openSpace('alice');
  space.change(over(PLAYING));
  space.leave();
  expect(space.sent).toEqual([OVER]);
});
