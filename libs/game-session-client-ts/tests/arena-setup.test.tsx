import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { useExpiredArenaSetup } from '@libs/game-session-client-ts/use-frame-setup';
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
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FrameScenario, hostSetup, setupProps } from './frame-fixture';

afterEach(cleanup);

function fixed<T>(value: T) {
  return readable(
    () => value,
    () => () => {}
  );
}

const room: AnyRoomClient = {
  state: fixed(
    TournamentsAttr([
      {
        id: 'arena',
        game: 'race',
        format: 'arena',
        durationMinutes: 5,
        createdAt: 0,
        endsAt: 300_000,
        seats: 2,
        players: ['avery-id', 'jordan-id'],
        first: 0,
        limit: null,
      },
    ])
  ),
  status: fixed(OFFLINE_STATUS),
  history: fixed([]),
  roster: fixed([]),
  command: () => {
    throw new Error('Unexpected room command');
  },
};

function renderArenaSetup() {
  const time = createHarnessClock();
  const game = newGameSession({
    id: 'game',
    creator: 'avery-id',
    position: 'race',
  });
  const paired = { ...game, tournamentPairing: 'arena' };
  const [current, change] = createSignal<GameSession>(paired);
  const [host, setHost] = createSignal(true);
  const setup = hostSetup();
  function Lobby() {
    const expired = useExpiredArenaSetup(current, () => setup.seats);
    return (
      <FrameScenario
        mode="vs-human"
        session={() =>
          setupProps({
            setup: expired() ?? setup,
            canCreate: host(),
            play: { ...FRAME_NO_PLAY, canCancel: host() },
          })
        }
      />
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
          <Lobby />
        </RoomClientsProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { time, game, paired, change, setHost };
}

test('only a matching Arena setup loses Start at the deadline and leaves cancellation to the host', () => {
  const { time, game, paired, change, setHost } = renderArenaSetup();
  time.clock.advance(299_999);
  flush();
  expect(screen.getByTestId('game-session-start')).toBeEnabled();
  time.clock.advance(1);
  flush();
  expect(screen.queryByTestId('game-session-start')).toBeNull();
  expect(screen.queryByTestId('game-session-ready')).toBeNull();
  expect(screen.queryByTestId('game-session-host-starts')).toBeNull();
  expect(screen.getByTestId('game-session-status').textContent).not.toContain(
    'Ready to start'
  );
  expect(screen.getByTestId('game-session-startable').textContent).toContain(
    'The Arena has ended'
  );
  setHost(false);
  flush();
  expect(screen.queryByTestId('game-session-cancel')).toBeNull();
  expect(screen.getByTestId('game-session-startable').textContent).toContain(
    'host can cancel'
  );
  setHost(true);
  for (const other of [game, { ...game, tournamentPairing: 'other' }]) {
    change(other);
    flush();
    expect(screen.getByTestId('game-session-start')).toBeEnabled();
  }
  change(paired);
  flush();
  fireEvent.click(screen.getByTestId('game-session-cancel'));
  expect(screen.getByTestId('game-session-cancel-confirm')).toBeEnabled();
});
