import { afterEach, expect, test } from 'bun:test';
import {
  createFrameConfirm,
  FrameConfirmDialog,
} from '@libs/game-session-client-ts/game-frame-shell';
import { useLeavePlay } from '@libs/game-session-client-ts/game-session-screen';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { TournamentsAttr } from '@libs/game-session-shared-ts/space-tournament';
import { SPACE_ROOM_NAME } from '@libs/spaces-client-ts/use-space-room-selector';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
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
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createMemo } from 'solid-js';

afterEach(cleanup);

function fixed<T>(value: T) {
  return readable(
    () => value,
    () => () => {}
  );
}

function roomFor(game: GameSession, arena: boolean): AnyRoomClient {
  const seats = game.sides.length;
  const tournament = {
    id: 'event',
    game: 'race',
    createdAt: 0,
    seats,
    players: ['alice', 'bob', 'chris', 'dan'].slice(0, seats),
    first: 0,
    limit: null,
  };
  return {
    state: fixed(
      TournamentsAttr([
        arena
          ? {
              ...tournament,
              format: 'arena',
              durationMinutes: 5,
              endsAt: 300_000,
            }
          : tournament,
      ])
    ),
    status: fixed(OFFLINE_STATUS),
    history: fixed([]),
    roster: fixed([]),
    command: () => {
      throw new Error('Unexpected room command');
    },
  };
}

function pairedRound(sides: GameSession['sides']): GameSession {
  return {
    ...newGameSession({
      id: 'game',
      creator: 'alice',
      position: 'race',
      sides,
    }),
    status: 'active',
    tournamentPairing: 'event',
    tournamentId: 'event',
  };
}

function mountRound(sides: GameSession['sides'], arena = true) {
  const game = pairedRound(sides);
  const time = createHarnessClock();
  const room = roomFor(game, arena);
  const sent: string[] = [];
  function Board() {
    const confirm = createFrameConfirm();
    const current = createMemo(() => game);
    const leave = useLeavePlay(
      {
        current,
        myId: () => 'alice',
        resignCurrent: (id) =>
          new Promise((resolve) => {
            sent.push(id);
            resolve(true);
          }),
      },
      () => true,
      () => undefined,
      {
        setupBack: () => undefined,
        draw: () => sides.length > 2,
      }
    );
    return (
      <>
        <SampleAction
          run={() => {
            confirm.ask('resign');
          }}
        >
          Resign
        </SampleAction>
        <SampleAction run={leave.back}>Back</SampleAction>
        <leave.Dialog />
        <FrameConfirmDialog
          confirm={confirm}
          drawnByResigning={sides.length > 2}
          resignMessage={leave.resignMessage()}
          onChoose={() => {
            sent.push(game.id);
            return Promise.resolve();
          }}
        />
      </>
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
          <Board />
        </RoomClientsProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return sent;
}

function ask(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  const message = screen.getByRole('dialog').textContent;
  fireEvent.click(screen.getByRole('button', { name: 'Keep playing' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  return message;
}

for (const sides of [
  ['white', 'black', 'red'],
  ['white', 'black', 'red', 'blue'],
] satisfies GameSession['sides'][]) {
  test(`Resign and Back both warn before leaving a ${sides.length}-seat Arena`, () => {
    const sent = mountRound(sides);
    for (const action of ['Resign', 'Back']) {
      const message = ask(action);
      expect(message).toContain('withdraws you from this Arena');
      expect(message).toContain('This game is void and no one earns points');
      expect(message).toContain('You keep your previous points');
      expect(message).not.toContain('in a draw');
    }
    expect(sent).toEqual([]);
  });
}

test('a two-player Arena resignation still loses only this game', () => {
  mountRound(['white', 'black']);
  for (const action of ['Resign', 'Back'])
    expect(ask(action)).toContain('You lose this game.');
});

test('a regular tournament still draws a game with more than two players', () => {
  mountRound(['white', 'black', 'red'], false);
  for (const action of ['Resign', 'Back'])
    expect(ask(action)).toContain('The round will end in a draw');
});
