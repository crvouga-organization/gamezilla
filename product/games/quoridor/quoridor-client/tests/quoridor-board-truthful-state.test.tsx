import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { renderSquare } from '@product/quoridor-board-client/testing';
import { createQuoridorBoard } from '@product/quoridor-client/quoridor-board';
import {
  quoridorBoardCells,
  withWallPreview,
} from '@product/quoridor-client/quoridor-board-cells';
import { quoridorTargetOptions } from '@product/quoridor-client/quoridor-board-tools';
import {
  quoridorGameClient,
  quoridorHillGameClient,
} from '@product/quoridor-client/quoridor-game-client';
import {
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import type { Quoridor } from '@product/quoridor-shared/quoridor-geometry';

import { fireEvent } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';

const SOUTH_WINS = 'e2 d9 e3 c9 e4 b9 e5 a9 e6 a8 e7 a7 e8 a6 e9'.split(' ');
const SOUTH_OUT_OF_WALLS =
  'a1h e8 c1h e9 e1h e8 g1h e9 a3h e8 c3h e9 e3h e8 g3h e9 a5h e8 c5h e9'.split(
    ' '
  );

function mount(start: Quoridor, interactive: boolean) {
  const { clock, timers } = createHarnessClock();
  const [game, setGame] = createSignal(start);
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        {createQuoridorBoard({
          get position() {
            return encodeQuoridor(game());
          },
          syncKey: 0,
          orientation: 'white',
          interactive,
          sound: false,
          setup: null,
          hand: null,
          committed: [],
          commitment: null,
          testId: 'truth',
          onAction: (action) => {
            const next = playQuoridor(game(), action);
            if (next !== null) setGame(next);
          },
        }).Board()}
      </TaskContext>
    </ClockProvider>
  ));
  return { view, setGame, game };
}

// regression: quoridor-read-only-board-shows-move-hints
test('watchers and finished games see no legal-move markers in either variant', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const opening = newQuoridor(mode);
    for (const cells of [
      quoridorBoardCells(opening, 'move', false).map(renderSquare),
      quoridorBoardCells(
        replayQuoridor('classic', SOUTH_WINS),
        'move',
        true
      ).map(renderSquare),
    ]) {
      expect(cells.filter((cell) => cell.glyph === '○')).toEqual([]);
      expect(cells.filter((cell) => cell.emphasis === 'preview')).toEqual([]);
      expect(cells.some((cell) => /legal move/.test(cell.label))).toBe(false);
    }
    expect(
      quoridorBoardCells(opening, 'move', true)
        .map(renderSquare)
        .some((cell) => cell.glyph === '○')
    ).toBe(true);
  }
  const { view } = mount(newQuoridor('classic'), false);
  expect(view.getByTestId('truth-wall-status').textContent).toBe(
    'Waiting for South red circle to move. This board is read-only.'
  );
  view.unmount();
});

// regression: quoridor-goal-marker-jumps-after-win
test('a finished classic game keeps marking the winner’s goal row', () => {
  const won = replayQuoridor('classic', SOUTH_WINS);
  expect(won.winner).toBe(0);
  const goals = quoridorBoardCells(won, 'move', false)
    .filter((cell) => cell.goal)
    .map((cell) => cell.id);
  expect(goals).toEqual(['a9', 'b9', 'c9', 'd9', 'e9', 'f9', 'g9', 'h9', 'i9']);
});

// regression: quoridor-classic-no-walls-mentions-pass
test('classic with no walls left never offers a pass the game does not have', () => {
  const { view } = mount(replayQuoridor('classic', SOUTH_OUT_OF_WALLS), true);
  const status = view.getByTestId('truth-wall-status').textContent;
  expect(status).toBe('You have no walls left. Move your pawn.');
  view.unmount();
});

// regression: quoridor-wall-tool-carries-into-next-turn
test('after a wall is placed the next turn starts with the pawn tool', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view } = mount(newQuoridor(mode), true);
    fireEvent.click(view.getByTestId('truth-coordinates'));
    fireEvent.click(view.getByTestId('truth-mode-h'));
    fireEvent.click(view.getByTestId('truth-action-d4h'));
    fireEvent.click(view.getByTestId('truth-wall-commit'));
    expect(
      view.getByTestId('truth-mode-move').getAttribute('aria-pressed')
    ).toBe('true');
    expect(view.getByTestId('truth-mode-h').getAttribute('aria-pressed')).toBe(
      'false'
    );
    expect(view.queryByTestId('truth-action-d4h')).toBeNull();
    expect(view.getByTestId('truth-action-d4')).toBeDefined();
    view.unmount();
  }
});

// regression: quoridor-picker-filter-matches-every-wall
test('the wall anchor picker filters by coordinate, not by shared label words', () => {
  const cells = quoridorBoardCells(newQuoridor('classic'), 'h', true);
  const options = quoridorTargetOptions('truth', 'h', cells);
  const matching = (query: string) =>
    options.filter((option) => option.searchText.includes(query));
  expect(matching('a').map((option) => option.value)).toEqual([
    'a8',
    'a7',
    'a6',
    'a5',
    'a4',
    'a3',
    'a2',
    'a1',
  ]);
  expect(matching('d4').map((option) => option.value)).toEqual(['d4']);
  expect(options.find((option) => option.value === 'd4')?.label).toBe(
    'Wall starts above d4'
  );
});

test('the turn offers Coordinates for either tool and Done returns focus without spending the turn', () => {
  for (const mode of ['classic', 'four', 'hill'] as const) {
    const opening = newQuoridor(mode);
    const { view, game } = mount(opening, true);
    const coordinates = () => view.getByRole('button', { name: 'Coordinates' });
    for (const [choice, tool] of [
      ['move', 'move'],
      ['wall', 'h'],
    ] as const) {
      const choose = view.getByTestId('truth-turn-' + choice);
      fireEvent.click(choose);
      expect(choose.closest('[data-quoridor-turn]')).toContainElement(
        coordinates()
      );
      fireEvent.click(coordinates());
      const active = view.getByTestId('truth-mode-' + tool);
      expect(active).toHaveAttribute('aria-pressed', 'true');
      expect(active).toHaveFocus();
      fireEvent.click(view.getByRole('button', { name: 'Done' }));
      expect(coordinates()).toHaveFocus();
      expect(game()).toEqual(opening);
    }
    fireEvent.click(view.getByTestId('truth-turn-wall'));
    fireEvent.click(view.getByTestId('truth-action-d4h'));
    expect(view.queryByTestId('truth-coordinates')).toBeNull();
    fireEvent.click(view.getByTestId('truth-wall-cancel'));
    expect(coordinates()).toBeEnabled();
    expect(game()).toEqual(opening);
    view.unmount();
  }
});

// regression: quoridor-wall-confirmation-drops-focus
test('Cancel and Place wall return focus to the active tool instead of the page', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view } = mount(newQuoridor(mode), true);
    fireEvent.click(view.getByTestId('truth-coordinates'));
    const active = () =>
      view.getByTestId('truth-mode-h').ownerDocument.activeElement;
    fireEvent.click(view.getByTestId('truth-mode-h'));
    fireEvent.click(view.getByTestId('truth-action-d4h'));
    const cancel = view.getByTestId('truth-wall-cancel');
    cancel.focus();
    fireEvent.click(cancel);
    expect(view.queryByTestId('truth-wall-cancel')).toBeNull();
    expect(active()).toBe(view.getByTestId('truth-mode-h'));
    fireEvent.click(view.getByTestId('truth-action-d4h'));
    const commit = view.getByTestId('truth-wall-commit');
    commit.focus();
    fireEvent.click(commit);
    expect(active()).toBe(view.getByTestId('truth-mode-move'));
    view.unmount();
  }
});

// regression: quoridor-refused-wall-hides-its-cause
test('an overlapping proposal leaves the existing wall drawn where they meet', () => {
  const game = replayQuoridor('classic', ['e5h']);
  const cells = withWallPreview(
    quoridorBoardCells(game, 'h', true),
    'd5h',
    'refused'
  );
  const at = (id: string) =>
    cells.map(renderSquare).find((cell) => cell.id === id);
  expect(at('e5')?.edges).toContain('top');
  expect(at('e5')?.previewEdges).not.toContain('top');
  expect(at('d5')?.previewEdges).toContain('top');
  expect(at('d5')?.emphasis).toBe('refused');
});

// regression: quoridor-loser-reads-game-won
test('the ending line is true for the loser as well as the winner', () => {
  for (const [client, reason] of [
    [quoridorGameClient, 'opposite row reached'],
    [quoridorHillGameClient, 'hill reached'],
  ] as const) {
    const line = client.presentation.endingDescription(reason) ?? '';
    expect(line).not.toMatch(/won/i);
    expect(line).toMatch(/reached\.$/);
  }
});
