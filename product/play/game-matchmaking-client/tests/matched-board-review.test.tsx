import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  renderStory,
  STORY_GAME,
  storyArgs,
} from '@product/game-matchmaking-client/matchmaking-screen-view.example';
import {
  heartsMatch,
  LiveMatch,
  MID_GAME,
  matchAfter,
  STORY_NOW,
} from '@product/game-matchmaking-client/multiplayer-match.example';
import { GameVisit, VisitSession } from '@product/space-ui-client/testing';
import { AVERY, CASEY } from '@product/spaces-client/spaces-story.example';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { FINISHED, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

function mountBoard(board: () => JSX.Element) {
  const time = createHarnessClock({ startMs: STORY_NOW });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        {board()}
      </TaskContext>
    </ClockProvider>
  ));
  flush();
}

function press(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

for (const me of [AVERY, CASEY]) {
  const playing = me === AVERY;
  test(`a ${playing ? 'player' : 'spectator'} sees four public cards and no private hand in the Hearts table snapshot`, () => {
    mountBoard(() => <LiveMatch game={heartsMatch()} me={me.id} online />);
    const trick = screen.getByRole('group', { name: 'Last trick' });
    expect(within(trick).getAllByRole('img')).toHaveLength(4);
    expect(
      within(trick).getByRole('img', { name: /Ace of clubs, Won/ })
    ).toBeVisible();
    expect(screen.queryByLabelText('Your hand')).toBeNull();
    expect(screen.queryByText(/Discs on board/)).toBeNull();
    expect(screen.queryByText(/5\+0/)).toBeNull();
  });

  test(`a ${playing ? 'player' : 'spectator'} can inspect earlier boards and return to the live turn`, () => {
    const game = matchAfter(MID_GAME);
    mountBoard(() => <LiveMatch game={game} me={me.id} online />);
    const board = () => screen.getByTestId('multiplayer-game');
    const turn = () =>
      screen.getByTestId('multiplayer-announcement').textContent;
    const liveTurn = turn();
    expect(board()).toHaveAttribute('data-can-move', String(playing));
    press('board-moves');
    press('multiplayer-move-2');
    expect(board()).toHaveAttribute('data-fen', game.fen);
    expect(board()).toHaveAttribute(
      'data-shown-position',
      matchAfter(MID_GAME.slice(0, 2)).fen
    );
    expect(board()).toHaveAttribute('data-can-move', 'false');
    expect(turn()).toBe(liveTurn);
    expect(screen.getByTestId('multiplayer-move-2')).toHaveAttribute(
      'aria-current',
      'step'
    );
    expect(screen.getByTestId('multiplayer-reviewing')).toHaveTextContent(
      'After 1... Column 4'
    );
    fireEvent.keyDown(screen.getByTestId('multiplayer-moves'), {
      key: 'ArrowLeft',
    });
    flush();
    expect(board()).toHaveAttribute(
      'data-shown-position',
      matchAfter(MID_GAME.slice(0, 1)).fen
    );
    expect(
      screen.getByTestId('multiplayer-return-to-current')
    ).toHaveAccessibleName('End · Return to the current position');
    press('multiplayer-return-to-current');
    expect(board()).toHaveAttribute('data-shown-position', game.fen);
    expect(board()).toHaveAttribute('data-can-move', 'false');
    press('multiplayer-review-start');
    expect(board()).toHaveAttribute('data-shown-position', matchAfter([]).fen);
    press('multiplayer-moves-close');
    expect(board()).toHaveAttribute('data-shown-position', game.fen);
    expect(board()).toHaveAttribute('data-can-move', String(playing));
    expect(turn()).toBe(liveTurn);
  });
}

// regression: watchers-lose-the-moves-when-the-space-locks
test('a guest whose space is locked reads the moves from the bar and returns to the live turn', async () => {
  const game = matchAfter(MID_GAME);
  mountBoard(() => (
    <VisitSession access="mirror">
      <GameVisit back={() => undefined}>
        <LiveMatch game={game} me={CASEY.id} online />
      </GameVisit>
    </VisitSession>
  ));
  const locked = () =>
    screen.getByTestId('multiplayer-game').closest('fieldset:disabled');
  expect(locked()).not.toBeNull();
  expect(screen.queryByTestId('board-moves')).toBeNull();
  const moves = await screen.findByRole('button', { name: 'Moves' });
  expect(moves).toBeEnabled();
  fireEvent.click(moves);
  flush();
  expect(locked()).toBeNull();
  expect(screen.queryByTestId('space-board-moves')).toBeNull();
  press('multiplayer-move-2');
  expect(screen.getByTestId('multiplayer-game')).toHaveAttribute(
    'data-shown-position',
    matchAfter(MID_GAME.slice(0, 2)).fen
  );
  expect(screen.getByTestId('multiplayer-game')).toHaveAttribute(
    'data-can-move',
    'false'
  );
  press('multiplayer-moves-close');
  expect(screen.getByTestId('multiplayer-game')).toHaveAttribute(
    'data-shown-position',
    game.fen
  );
  expect(locked()).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Moves' })).toBeEnabled();
});

test('the stage example updates its board selection while reviewing moves', () => {
  const story = renderStory({ announcement: { title: 'Your turn.' } });
  mountBoard(() =>
    story({ ...storyArgs(), stage: 'playing', game: STORY_GAME })
  );
  press('board-moves');
  press('multiplayer-move-2');
  expect(screen.getByTestId('multiplayer-move-2')).toHaveAttribute(
    'aria-current',
    'step'
  );
  expect(screen.getByTestId('multiplayer-reviewing')).toHaveTextContent(
    'After 1... 4'
  );
  expect(screen.getByTestId('game-session-board')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Next move' })).toBeEnabled();
  press('multiplayer-review-forward');
  expect(screen.getByTestId('multiplayer-move-3')).toHaveAttribute(
    'aria-current',
    'step'
  );
});

test('reaching either end of the move record leaves the reverse action focused', () => {
  const story = renderStory({ announcement: { title: 'Your turn.' } });
  mountBoard(() =>
    story({ ...storyArgs(), stage: 'playing', game: STORY_GAME })
  );
  const reach = (action: string, reverse: string) => {
    screen.getByTestId(action).focus();
    press(action);
    expect(screen.getByTestId(action)).toBeDisabled();
    expect(screen.getByTestId(reverse)).toHaveFocus();
  };
  const previous = 'multiplayer-review-back';
  const next = 'multiplayer-review-forward';
  press('board-moves');
  press('multiplayer-move-1');
  reach(previous, next);
  reach('multiplayer-return-to-current', previous);
  press(previous);
  reach(next, previous);
  reach('multiplayer-review-start', next);
});

test('a finished game keeps its board and record available and returns to the result', () => {
  const mounted = mountScreen({ stage: 'finished', props: { game: FINISHED } });
  const review = () =>
    within(screen.getByRole('dialog', { name: 'Game over' })).getByTestId(
      'multiplayer-open-moves'
    );
  fireEvent.click(review());
  flush();
  expect(screen.getByTestId('slot-board')).toBeVisible();
  press('multiplayer-open-record');
  press('multiplayer-copy-game-record');
  expect(mounted.props().commands.copy).toHaveBeenCalledWith(
    FINISHED.record?.record
  );
  press('multiplayer-open-record-close');
  press('multiplayer-moves-close');
  expect(review()).toBeVisible();
});

test('a match keeps its board on screen while its result opens', () => {
  const waiting = new Set<(at: number) => void>();
  const mounted = mountScreen({
    stage: 'playing',
    frame: {
      synchronizedWithPaint: true,
      request: (run) => waiting.add(run).size,
      cancel: () => undefined,
    },
  });
  const boardsAfterPaints = (paints: number): number[] =>
    Array.from({ length: paints }, () => {
      const due = [...waiting];
      waiting.clear();
      for (const run of due) run(0);
      mounted.advance(50);
      return screen.queryAllByTestId('slot-board').length;
    });
  expect(boardsAfterPaints(6).at(-1)).toBe(1);

  mounted.set({ game: FINISHED });
  mounted.setStage('finished');
  expect(boardsAfterPaints(20)).toEqual(Array.from({ length: 20 }, () => 1));
  expect(screen.getByRole('dialog', { name: 'Game over' })).toBeVisible();
});

test('review stays on move two while the live game advances, then catches up in one press', () => {
  const [live, update] = createSignal(matchAfter(MID_GAME));
  mountBoard(() => <LiveMatch game={live()} me={CASEY.id} online />);
  press('board-moves');
  press('multiplayer-move-2');
  const board = () => screen.getByTestId('multiplayer-game');
  const selected = board().getAttribute('data-shown-position');
  const next = matchAfter([...MID_GAME, 1]);
  update(next);
  flush();
  expect(board()).toHaveAttribute('data-fen', next.fen);
  expect(board()).toHaveAttribute('data-shown-position', selected);
  expect(screen.getByTestId('multiplayer-moves-close')).toHaveTextContent(
    'Back to live'
  );
  expect(screen.getByTestId('multiplayer-reviewing')).toHaveTextContent(
    '5 moves behind'
  );
  press('multiplayer-moves-close');
  expect(board()).toHaveAttribute('data-shown-position', next.fen);
  expect(board()).toHaveAttribute('data-can-move', 'false');
});
