import { afterEach, expect, spyOn, test } from 'bun:test';
import * as user from '@libs/auth-client-ts/use-current-user';
import { GameSessionSeatsNote } from '@libs/game-session-client-ts/game-session-seats-note';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { SpaceOpenRoomsStoreProvider } from '@libs/spaces-client-ts/space-open-rooms-store';
import { SpaceRoomProvider } from '@libs/spaces-client-ts/space-room-context';
import { SPACE_ROOM_NAME } from '@libs/spaces-client-ts/use-space-room-selector';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  OFFLINE_STATUS,
  readable,
} from '@pkgs/room-root-client-ts/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@pkgs/room-root-client-ts/room-clients-context';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { pendingSyncEngine } from './frame-pending-status-fixture';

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

const OVER = { ...UNDER_WAY, people: [], underWay: false };

function moved(revision: number): GameSessions {
  return { current: { ...PLAYING, revision }, history: [] };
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

function openSpace(me: string) {
  const time = createHarnessClock();
  const sent: unknown[] = [];
  const games = changing(GameSessionsAttr(moved(0)));
  const rooms = new Map([[SPACE_ROOM_NAME, roomOf(games.source)]]);
  const [inSpace, setInSpace] = createSignal(true);
  const online = changing({ ...INITIAL_SYNC_STATUS, online: true });
  const identity = spyOn(user, 'useMyId').mockReturnValue(() => me);
  const finish = observeSolidDiagnostics();
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SyncEngineProvider
        value={{
          ...pendingSyncEngine(),
          status: {
            getSnapshot: () => online.source.read(),
            subscribe: (listener) => online.source.watch(listener),
          },
        }}
      >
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
    connect: (connected: boolean) =>
      online.set({ ...INITIAL_SYNC_STATUS, online: connected }),
    leave: () => {
      setInSpace(false);
      flush();
    },
    [Symbol.dispose]: () => {
      cleanup();
      identity.mockRestore();
      finish();
    },
  };
}

test('the first seated person tells who is playing at once', () => {
  using space = openSpace('alice');
  expect(space.sent).toEqual([UNDER_WAY]);
  space.wait(5_000);
  expect(space.sent).toHaveLength(1);
});

test('the second seated person tells it once after a pause, however often the game changes meanwhile', () => {
  using space = openSpace('bob');
  space.wait(600);
  space.change(moved(1));
  space.wait(600);
  space.change(moved(2));
  expect(space.sent).toEqual([]);
  space.wait(300);
  expect(space.sent).toEqual([UNDER_WAY]);
  space.change(moved(3));
  space.wait(5_000);
  expect(space.sent).toHaveLength(1);
});

// regression: quickly-ended-game-lists-unsaved-changes
test('a game that ends during the pause is never told as still being played', () => {
  using space = openSpace('bob');
  space.wait(1_000);
  space.change({
    current: null,
    history: [{ ...PLAYING, status: 'cancelled' }],
  });
  space.wait(1_400);
  expect(space.sent).toEqual([]);
  space.wait(100);
  expect(space.sent).toEqual([OVER]);
});

test('leaving during the pause tells nothing any more', () => {
  using space = openSpace('bob');
  space.wait(500);
  space.leave();
  space.wait(5_000);
  expect(space.sent).toEqual([]);
});

test('losing the connection during the pause tells it after the connection is back', () => {
  using space = openSpace('bob');
  space.wait(500);
  space.connect(false);
  space.wait(5_000);
  expect(space.sent).toEqual([]);
  space.connect(true);
  space.wait(1_500);
  expect(space.sent).toEqual([UNDER_WAY]);
});
