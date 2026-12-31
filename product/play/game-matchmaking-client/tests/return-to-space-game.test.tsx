import { afterEach, expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { RoomState } from '@platform/room-shared/types';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import { useUnfinishedGame } from '@product/game-matchmaking-client/use-unfinished-game';
import {
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { AppGamesProvider } from '@product/spaces-client/games-provider';
import * as openRooms from '@product/spaces-client/space-open-rooms-store';
import * as openSessions from '@product/spaces-client/use-open-space-session-ids';
import { cleanup, render } from '@solidjs/testing-library';
import { createEffect, createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

const ME = '11111111-1111-4111-8111-111111111111';
const GAME = {
  ...newGameSession({ id: 'game', creator: ME, position: 'race' }),
  status: 'active' as const,
};
const PLAYING = GameSessionsAttr({ current: GAME, history: [] });
const FINISHED = GameSessionsAttr({
  current: { ...GAME, status: 'completed' },
  history: [],
});

function deviceTold(noted: readonly string[]) {
  const rows = noted.map((space_id) => ({ space_id }));
  return Object.assign(
    fakeSyncEngine({
      status: {
        getSnapshot: () => INITIAL_SYNC_STATUS,
        subscribe: () => () => undefined,
      },
    }),
    {
      watch: (query: Sql<Record<string, unknown>>) => ({
        getSnapshot: () =>
          query.sql.includes('FROM chess_game_session_seats') ? rows : [],
        getHydrated: () => true,
        subscribe: () => () => undefined,
      }),
    }
  );
}

function openApp(noted: readonly string[], openHere: readonly string[]) {
  let offered: string | null = 'not read';
  const time = createHarnessClock();
  const [answered, setAnswered] = createSignal<RoomState | null>(null);
  const [sessionsKnown, setSessionsKnown] = createSignal(true);
  const stubs = [
    spyOn(openRooms, 'useOpenSpaceWhere').mockImplementation((holds) => () => {
      const state = answered();
      return state !== null && holds(state) ? 'space' : null;
    }),
    spyOn(openSessions, 'useOpenSpaceSessionIds').mockReturnValue({
      spaceIds: () => openHere,
      isLoading: () => !sessionsKnown(),
    }),
  ];
  function Probe() {
    createEffect(useUnfinishedGame({ myId: () => ME }).game, (game) => {
      offered = game?.kind === 'custom' ? game.spaceId : null;
    });
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <SyncEngineProvider value={deviceTold(noted)}>
          <AppGamesProvider registry={{ games: [], clients: [] }}>
            <Probe />
          </AppGamesProvider>
        </SyncEngineProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  return {
    offered: () => offered,
    answer: (state: RoomState | null): void => {
      setAnswered(() => state);
      flush();
    },
    knowSessions: (known: boolean): void => {
      setSessionsKnown(known);
      flush();
    },
    [Symbol.dispose]: () => {
      cleanup();
      for (const stub of stubs) stub.mockRestore();
    },
  };
}

test('a game that nobody noted is offered on the device it is played on', () => {
  using app = openApp([], ['space']);
  expect(app.offered()).toBeNull();
  app.answer(PLAYING);
  expect(app.offered()).toBe('space');
  app.answer(FINISHED);
  expect(app.offered()).toBeNull();
});

// regression: other-device-not-offered-the-friend-game
test('a device without that space open offers the game it was told about', () => {
  using app = openApp(['space'], []);
  expect(app.offered()).toBe('space');
  app.knowSessions(false);
  expect(app.offered()).toBeNull();
});

test('with the space open here, only its own answer decides, never an old note', () => {
  using app = openApp(['space'], ['space']);
  expect(app.offered()).toBeNull();
  app.answer(PLAYING);
  expect(app.offered()).toBe('space');
  app.answer(FINISHED);
  expect(app.offered()).toBeNull();
});

test('an old note about an open space does not hide a game somewhere else', () => {
  using app = openApp(['space', 'elsewhere'], ['space']);
  expect(app.offered()).toBe('elsewhere');
});
