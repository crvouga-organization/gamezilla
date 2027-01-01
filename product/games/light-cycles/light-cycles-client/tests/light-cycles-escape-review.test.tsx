import { afterEach, expect, mock, test } from 'bun:test';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PracticeJourney } from '@product/game-menu-client/game-menu-catalog.example';
import {
  boardArgs,
  createConfirmedSimulationFixture,
} from '@product/game-session-client/game-frame-table.example';
import {
  LightCyclesBoardView,
  LightCyclesPracticeBoard,
} from '@product/light-cycles-client/light-cycles-board-view';
import {
  lightCyclesDuelClient,
  lightCyclesTrioClient,
} from '@product/light-cycles-client/light-cycles-game-client';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { race } from './light-cycles-escape-race';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

const question = 'Could I have escaped?';
const review = () => screen.getByTestId('game-session-board-review');

function table(
  initial: string,
  side: GameSide = 'white',
  mode: 'play' | 'replay' | 'practice' = 'play'
) {
  const feed = createConfirmedSimulationFixture(side);
  const [shown, setShown] = createSignal(initial);
  const input = mock(() => {});
  const controls = {
    sides: [side],
    paused: false,
    stale: false,
    onInput: input,
    onRelease: input,
  };
  const props = boardArgs(initial, {
    orientation: side,
    replay: mode === 'replay',
    onAction: input,
  });
  const Board =
    mode === 'practice' ? LightCyclesPracticeBoard : LightCyclesBoardView;
  const game = side === 'red' ? lightCyclesTrioClient : lightCyclesDuelClient;
  const view = renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <PracticeJourney game={game}>
        <feed.Provider>
          <Board
            position={shown()}
            simulation={controls}
            orientation={props.orientation}
            interactive={props.interactive}
            sound={props.sound}
            syncKey={props.syncKey}
            onAction={props.onAction}
            testId={props.testId}
            setup={props.setup}
            hand={props.hand}
            committed={props.committed}
            commitment={props.commitment}
            replay={props.replay}
          />
        </feed.Provider>
      </PracticeJourney>
    </TaskContext>
  ));
  return {
    input,
    feed,
    view,
    show(position: string) {
      setShown(position);
      flush();
    },
    confirm(position: string, tick: number, completed = false) {
      feed.send({ position, tick, side, completed });
      flush();
    },
  };
}

test('try both directions after the confirmed finish without steering or changing the result', async () => {
  const game = race(2, '1');
  game.move(4);
  game.move(14, ['black', 'up']);
  const before = game.move(12, ['black', 'right']);
  const board = table(before);
  expect(board.feed.observing()).toBe(true);
  board.confirm(before, game.tick());
  const after = game.move(1);
  board.show(after);
  board.confirm(after, game.tick());
  expect(review()).toHaveTextContent('Comet hit a wall.');
  expect(screen.queryByRole('button', { name: question })).toBeNull();
  board.confirm(after, game.tick(), true);
  const open = screen.getByRole('button', { name: question });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  open.click();
  const up = await screen.findByRole('button', { name: 'Go up' });
  const down = screen.getByRole('button', { name: 'Go down' });
  const answer = within(review()).getByRole('status');
  expect(answer).toHaveTextContent('Only your direction changes');
  expect(screen.getByText(/At column 40, row 7/)).toHaveTextContent('right');
  expect(screen.queryByRole('button', { name: 'Go left' })).toBeNull();
  down.click();
  expect(answer).toHaveTextContent('same cell at once');
  expect(down).toHaveAttribute('aria-pressed', 'true');
  up.click();
  expect(answer).toHaveTextContent('for that step at column 40, row 6');
  expect(up).toHaveAttribute('aria-pressed', 'true');
  expect(down).toHaveAttribute('aria-pressed', 'false');
  expect(review()).toHaveTextContent('Ember won');
  expect(
    screen.getByRole('button', { name: 'Practice turning at a wall' })
  ).toBeVisible();
  expect(board.input).not.toHaveBeenCalled();
  board.feed.send(null);
  flush();
  expect(screen.queryByRole('button', { name: question })).toBeNull();
  expect(review()).toHaveTextContent('Comet hit a wall.');
  board.view.unmount();
  expect(board.feed.observing()).toBe(false);
});

test('an early crash remains hidden while the other riders play, then belongs to the confirmed rider', async () => {
  const game = race(3, '1');
  const before = game.move(14);
  const board = table(before, 'red');
  board.confirm(before, game.tick());
  const hit = game.move(1);
  board.confirm(hit, game.tick());
  board.show(hit);
  expect(screen.queryByRole('button', { name: question })).toBeNull();
  const end = game.move(6);
  board.confirm(end, game.tick(), true);
  expect(screen.queryByRole('button', { name: question })).toBeNull();
  board.show(end);
  screen.getByRole('button', { name: question }).click();
  expect(await screen.findByText(/At column 31, row 21/)).toHaveTextContent(
    'down'
  );
  expect(review()).toHaveTextContent('Comet hit a trail.');
  expect(screen.getAllByRole('button', { name: question })).toHaveLength(1);
  expect(board.input).not.toHaveBeenCalled();
});

test.each([
  'reset',
  'no prior',
  'replay',
  'practice',
  'different result',
] as const)('%s never exposes the escape choices', (mode) => {
  const game = race(2, '1');
  const before = game.move(6, ['white', 'up']);
  const board = table(
    before,
    'white',
    mode === 'replay' || mode === 'practice' ? mode : 'play'
  );
  if (mode !== 'no prior') board.confirm(before, game.tick());
  if (mode === 'reset') board.feed.send(null);
  const after = game.move(1);
  board.show(
    mode === 'different result'
      ? race(2, '1').move(7, ['black', 'down'])
      : after
  );
  board.confirm(after, game.tick(), true);
  expect(screen.queryByRole('button', { name: question })).toBeNull();
  expect(board.input).not.toHaveBeenCalled();
});
