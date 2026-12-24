import { afterEach, expect, test } from 'bun:test';
import { FramePlayersView } from '@product/game-session-client/game-frame-table-view';
import { useSideClock } from '@product/game-session-client/game-session-status';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { playSeat } from './frame-fixture';
import {
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';

afterEach(cleanup);

function mountTimedTable(serverAheadMs = 0, startedAgoMs = 0, opponent = '') {
  const fixture = pendingFrameModel();
  const time = createHarnessClock({ startMs: 100_000 });
  const game = {
    ...fixture.initial,
    minutes: 2,
    turnStartedAt: time.clock.now() + serverAheadMs - startedAgoMs,
    black: { ...fixture.initial.black, person: opponent },
    remaining: { ...fixture.initial.remaining, white: 120_000, black: 120_000 },
  };
  fixture.setCurrent(game);
  renderPendingFrame(
    () => {
      const white = useSideClock(fixture.model, 'white');
      const black = useSideClock(fixture.model, 'black');
      return (
        <FramePlayersView
          table={{
            shape: 'rail',
            near: playSeat('white', 'Alice', { clock: white() }),
            others: [
              playSeat('black', 'Bob', {
                clock: black(),
                choosing:
                  fixture.model.current()?.awaiting.includes('black') === true,
              }),
            ],
          }}
          onChoose={async () => undefined}
        />
      );
    },
    time,
    serverAheadMs
  );
  return { game, clock: time.clock, setGame: fixture.setCurrent };
}

const white = () => screen.getByTestId('game-session-white-clock');
const paused = () => screen.queryByTestId('game-session-clocks-paused');
const timer = () => white().closest('[role="timer"]');

test('the clock stays still through simultaneous choices and starts on the public turn', () => {
  const { game, clock, setGame } = mountTimedTable();
  setGame({ ...game, awaiting: ['black'], committed: ['white'] });
  expect(paused()).toHaveTextContent('Clocks paused');
  expect(timer()).toHaveAttribute('data-active', 'false');
  expect(clock.nextDueAt()).toBeNull();
  clock.advance(15_000);
  flush();
  expect(white()).toHaveTextContent('2:00');
  setGame({ ...game, turnStartedAt: clock.now() });
  expect(paused()).toBeNull();
  expect(timer()).toHaveAttribute('data-active', 'true');
  clock.advance(1_000);
  flush();
  expect(white()).toHaveTextContent('1:59');
  expect(screen.getByTestId('game-session-black-clock')).toHaveTextContent(
    '2:00'
  );
});

test('an availability pause stops the active clock and pending ticks', () => {
  const { game, clock, setGame } = mountTimedTable();
  expect(timer()).toHaveAttribute('data-active', 'true');
  setGame({ ...game, turnStartedAt: null });
  expect(timer()).toHaveAttribute('data-active', 'false');
  expect(clock.nextDueAt()).toBeNull();
  setGame({ ...game, minutes: 0, awaiting: ['black'] });
  expect(paused()).toBeNull();
  expect(screen.queryByRole('timer')).toBeNull();
});

test.each([
  ['half a minute slow', 30_000],
  ['half a minute fast', -30_000],
])(
  'a clock shared with another person is right when the device is %s',
  (_, serverAheadMs) => {
    const { clock } = mountTimedTable(serverAheadMs, 10_000, 'bob');
    expect(white()).toHaveTextContent('1:50');
    clock.advance(1_000);
    flush();
    expect(white()).toHaveTextContent('1:49');
  }
);

test('a game played alone keeps to the device that times it', () => {
  const { game, setGame, clock } = mountTimedTable(30_000);
  setGame({ ...game, turnStartedAt: clock.now() - 10_000 });
  expect(white()).toHaveTextContent('1:50');
});
