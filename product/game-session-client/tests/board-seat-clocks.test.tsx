import { afterEach, expect, test } from 'bun:test';
import type { FrameTable } from '@product/game-session-client/game-frame-view-types';
import { sideRecord } from '@product/game-session-client/game-session-side-record';
import { useSideClock } from '@product/game-session-client/game-session-status';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { useParticipant } from '@platform/game-ui-client/participants';
import { TurnGamesProvider } from '@platform/turn-game-client/turn-games-context';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FrameScenario, frameProps, playSeat, status } from './frame-fixture';
import { fixtureTurnGames } from './frame-pending-status-fixture';
import { SyncedClock } from './synced-clock-fixture';

afterEach(cleanup);

function CardTable() {
  const lend = useParticipant();
  return <>{GAME_SIDES.map((side) => lend?.(side).content)}</>;
}

function initialTable() {
  const time = createHarnessClock({ startMs: 446_000 });
  const [away, setAway] = createSignal(true);
  const [current, setCurrent] = createSignal<GameSession>({
    ...newGameSession({
      id: 'card-table',
      creator: 'avery',
      position: 'fixture:4',
      sides: GAME_SIDES,
    }),
    black: { kind: 'person', person: 'jordan' },
    red: { kind: 'person', person: 'morgan' },
    blue: { kind: 'person', person: 'robin' },
    status: 'active',
    minutes: 5,
    startedAt: 0,
    turnStartedAt: time.clock.now(),
    turn: 'red',
    remaining: { white: 273_000, black: 242_000, red: 180_000, blue: 59_000 },
    awaiting: ['white', 'black', 'blue'],
    committed: ['red'],
  });

  return { time, current, setAway, setCurrent, away };
}

function LiveTable(props: {
  state: ReturnType<typeof initialTable>;
  viewerSide: GameSide | null;
}) {
  const { current, away } = props.state;
  const viewerSide = props.viewerSide;
  const clocks = sideRecord((side) => useSideClock({ current }, side));
  const near = viewerSide ?? 'white';
  const seat = (side: GameSide) => {
    const game = current();
    const person = game[side].person;
    return playSeat(side, person, {
      holder: { kind: 'person', person },
      participant: { gameId: 'example', side },
      clock: clocks[side](),
      state:
        side === 'black' && away()
          ? { kind: 'reconnecting', label: 'Away' }
          : null,
      choosing: game.awaiting.includes(side),
      committed: game.committed.includes(side),
    });
  };
  const session = frameProps({
    title: 'Card table',
    viewerSide,
    sides: GAME_SIDES,
    playfield: 'card-table',
    status: status({ minutes: 5 }),
  });
  return (
    <FrameScenario
      mode="vs-human"
      session={() => ({
        ...session,
        get table(): FrameTable {
          return {
            shape: 'board',
            near: seat(near),
            others: GAME_SIDES.filter((side) => side !== near).map(seat),
          };
        },
        get board() {
          return <CardTable />;
        },
      })}
    />
  );
}

function mountTable(viewerSide: GameSide | null) {
  const state = initialTable();
  const { time, setCurrent, setAway } = state;
  renderWithI18n(() => (
    <SyncedClock time={time}>
      <TaskContext viewport={{ width: 375, height: 812 }}>
        <TurnGamesProvider rules={fixtureTurnGames} presentations={[]}>
          <LiveTable state={state} viewerSide={viewerSide} />
        </TurnGamesProvider>
      </TaskContext>
    </SyncedClock>
  ));
  return {
    advance(ms: number) {
      time.clock.advance(ms);
      flush();
    },
    finishPassing() {
      setAway(false);
      setCurrent((game) => ({
        ...game,
        awaiting: [],
        committed: [],
        turnStartedAt: time.clock.now(),
      }));
      flush();
    },
  };
}

function expectSeats(redTime: string, running: GameSide | null) {
  const times = { white: '4:33', black: '4:02', red: redTime, blue: '0:59' };
  for (const side of GAME_SIDES) {
    const seat = within(screen.getByTestId(`game-session-${side}`));
    expect(seat.getByText(times[side])).toBeVisible();
    expect(seat.getByRole('timer')).toHaveAttribute(
      'data-active',
      String(side === running)
    );
  }
}

for (const viewer of ['red', null] as const) {
  test(`375px card table: a ${viewer ? 'player' : 'spectator'} sees each seat's clock and who is away during passing`, () => {
    const table = mountTable(viewer);
    const red = within(screen.getByTestId('game-session-red'));
    if (viewer) expect(red.getByText('You')).toBeVisible();
    else expect(screen.queryByText('You')).toBeNull();
    expect(red.getByText('Chosen')).toBeVisible();
    expect(screen.getByText('Clocks paused')).toBeVisible();
    expectSeats('3:00', null);
    table.advance(10_000);
    expect(
      within(screen.getByTestId('game-session-black')).getByText('Away')
    ).toBeVisible();
    expectSeats('3:00', null);

    table.finishPassing();
    expect(screen.queryByText('Away')).toBeNull();
    expect(screen.queryByText('Chosen')).toBeNull();
    expect(screen.queryByText('Clocks paused')).toBeNull();
    expectSeats('3:00', 'red');
    table.advance(1_000);
    expectSeats('2:59', 'red');
  });
}
