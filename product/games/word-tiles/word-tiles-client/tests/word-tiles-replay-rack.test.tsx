import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { rackTileIds } from '@product/word-tiles-shared/word-tiles-puzzle';
import { WORD_TILES_RULES } from '@product/word-tiles-shared/word-tiles-rules';
import { fireEvent } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { wordTilesGameClient } from '../src/word-tiles-game-client';

const PRIVATE_RACKS = 'Racks stay private to their players.';

async function watchedBoard(replay: boolean, suggested: string | null = null) {
  const plays = suggested ? [] : ['play:g8C.h8A.i8T'];
  const Board = wordTilesGameClient.presentation.Board;
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext>
          <Loading fallback={null}>
            <Board
              position={WORD_TILES_RULES[2].replay(plays, plays.length)}
              replay={replay}
              suggested={suggested}
              lastAction={plays[0] ?? null}
              orientation="white"
              interactive={false}
              syncKey={0}
              testId="wt"
              setup={null}
              hand={null}
              committed={[]}
              commitment={null}
              onAction={() => undefined}
            />
          </Loading>
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  await view.findByTestId('wt-cell-h8');
  return view;
}

test('a live game says why a watcher sees no racks; a replay has none to keep private', async () => {
  const live = await watchedBoard(false);
  expect(live.queryByText(PRIVATE_RACKS)).not.toBeNull();
  live.unmount();
  const replay = await watchedBoard(true);
  expect(replay.queryByText(PRIVATE_RACKS)).toBeNull();
  replay.unmount();
});

async function openDrill() {
  const view = await watchedBoard(true, 'play:h4S.h5T.h6E.h7A.h8R.h9I.h10N');
  fireEvent.click(
    view.getByRole('button', { name: 'Replay seven-tile bonus' })
  );
  const reset = await view.findByRole('button', { name: 'Reset drill' });
  const puzzle = (id: string) => view.getByTestId('word-tiles-puzzle-' + id);
  return { view, reset, puzzle };
}

test('Reset drill clears unfinished placements before the first submission and on retry', async () => {
  const { view, reset, puzzle } = await openDrill();
  for (const cell of ['h8', 'i8']) {
    fireEvent.click(puzzle('rack-0'));
    fireEvent.click(puzzle('cell-' + cell));
    expect(puzzle('cell-' + cell).getAttribute('data-state')).toBe('tentative');
    expect(puzzle('recall').hasAttribute('disabled')).toBe(false);
    fireEvent.click(reset);
    expect(puzzle('cell-' + cell).getAttribute('data-state')).toBe('empty');
    expect(puzzle('recall').hasAttribute('disabled')).toBe(true);
  }
  fireEvent.click(view.getByRole('button', { name: 'Back to review' }));
  expect(view.getByTestId('wt-cell-h8')).toBeTruthy();
});

test('a solved drill offers a fresh attempt or a return to the recorded play', async () => {
  const { view, reset, puzzle } = await openDrill();
  for (const [index, tile] of rackTileIds('STEARIN').entries()) {
    fireEvent.click(puzzle('rack-' + tile));
    fireEvent.click(puzzle('cell-h' + (index + 4)));
  }
  fireEvent.click(puzzle('submit'));
  expect(puzzle('complete').textContent).toContain('Puzzle solved');
  expect(view.queryByRole('button', { name: 'Puzzle library' })).toBeNull();
  fireEvent.click(reset);
  expect(view.queryByTestId('word-tiles-puzzle-complete')).toBeNull();
  expect(view.queryByTestId('word-tiles-puzzle-score')).toBeNull();
  expect(puzzle('cell-h8').getAttribute('data-state')).toBe('empty');
  expect(puzzle('recall').hasAttribute('disabled')).toBe(true);
  fireEvent.click(view.getByRole('button', { name: 'Back to review' }));
  expect(view.getByTestId('wt-cell-h8')).toBeTruthy();
});
