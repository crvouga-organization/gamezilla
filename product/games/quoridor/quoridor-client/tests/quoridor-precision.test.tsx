import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { renderSquare } from '@product/quoridor-board-client/testing';
import { createQuoridorBoard } from '@product/quoridor-client/quoridor-board';
import { quoridorBoardCells } from '@product/quoridor-client/quoridor-board-cells';
import {
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
} from '@product/quoridor-shared/quoridor';

import { fireEvent } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';

function mountBoard() {
  const { clock, timers } = createHarnessClock();
  const [game, setGame] = createSignal(newQuoridor('classic'));
  const actions: string[] = [];
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        {createQuoridorBoard({
          get position() {
            return encodeQuoridor(game());
          },
          orientation: 'white',
          interactive: true,
          sound: false,
          syncKey: 0,
          setup: null,
          hand: null,
          committed: [],
          commitment: null,
          testId: 'precision',
          onAction: (action) => {
            actions.push(action);
            const next = playQuoridor(game(), action);
            if (next) setGame(next);
          },
        }).Board()}
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(view.getByTestId('precision-coordinates'));
  return { view, actions };
}

test('opening destinations and d4 wall anchor have precise coordinate choices', async () => {
  // regression: quoridor-phone-precise-targets
  const { view, actions } = mountBoard();
  fireEvent.click(view.getByTestId('precision-precise-target'));
  fireEvent.click(await view.findByTestId('precision-precise-e2'));
  expect(actions).toEqual(['e2']);
  fireEvent.click(view.getByTestId('precision-mode-h'));
  fireEvent.click(view.getByTestId('precision-precise-target'));
  fireEvent.click(await view.findByTestId('precision-precise-d4'));
  expect(actions).toEqual(['e2']);
  expect(
    view
      .getByTestId('precision-action-d4h')
      .getAttribute('data-preview-edge-top')
  ).toBe('true');
  fireEvent.click(view.getByTestId('precision-wall-cancel'));
  expect(actions).toEqual(['e2']);
  fireEvent.click(view.getByTestId('precision-precise-target'));
  fireEvent.click(await view.findByTestId('precision-precise-d4'));
  fireEvent.click(view.getByTestId('precision-wall-commit'));
  expect(actions).toEqual(['e2', 'd4h']);
  expect(
    view.getByTestId('precision-action-d4').getAttribute('data-edge-top')
  ).toBe('true');
  view.unmount();
});

test('wall modes, target and confirmation share the working board container', () => {
  // regression: quoridor-split-wall-editing
  // regression: quoridor-detached-wall-controls
  const { view } = mountBoard();
  const board = view
    .getByTestId('precision')
    .closest('[data-quoridor-surface]');
  expect(board?.nextElementSibling).toBe(view.getByTestId('precision-tools'));
  expect(
    view
      .getByTestId('precision-tools')
      .nextElementSibling?.contains(
        view.getByTestId('precision-precise-target')
      )
  ).toBe(true);
  fireEvent.click(view.getByTestId('precision-mode-h'));
  fireEvent.click(view.getByTestId('precision-action-d4h'));
  const commit = view.getByTestId('precision-wall-commit');
  expect(commit.parentElement?.parentElement).toBe(board?.parentElement);
  expect(view.getAllByTestId('precision-mode-h')).toHaveLength(1);
  view.unmount();
});

test('Classic goal row and Hill center do not use the heavy physical outline', () => {
  // regression: quoridor-goal-resembles-wall
  for (const mode of ['classic', 'hill'] as const) {
    const game = present(
      playQuoridor(newQuoridor(mode), 'd4h'),
      "playQuoridor(newQuoridor(mode), 'd4h')"
    );
    const cells = quoridorBoardCells(game, 'move', true).map(renderSquare);
    const goals = cells.filter((cell) => cell.goal);
    expect(goals).toHaveLength(mode === 'classic' ? 9 : 1);
    expect(goals.every((cell) => cell.outlined === false)).toBe(true);
    expect(cells.find((cell) => cell.id === 'd4')?.edges).toContain('top');
  }
});

// regression: quoridor-compact-tool-visible-name-mismatch
test('compact wall labels remain within their spoken control names', () => {
  const { view } = mountBoard();
  for (const name of ['Horizontal wall', 'Vertical wall']) {
    const button = view.getByRole('button', { name });
    expect(name.toLowerCase()).toContain(
      button.textContent.trim().toLowerCase()
    );
  }
  view.unmount();
});

// regression: quoridor-wall-start-wording
// regression: quoridor-wall-coordinate-decoding
test('d4 search names only its anchor and rotation keeps a persistent wall preview', async () => {
  const { view, actions } = mountBoard();
  const horizontal = view.getByRole('button', { name: 'Horizontal wall' });
  expect(horizontal.textContent?.trim()).toBe('Horizontal wall');
  fireEvent.click(horizontal);
  fireEvent.click(view.getByTestId('precision-precise-target'));
  fireEvent.input(view.getByRole('searchbox'), { target: { value: 'd4' } });
  expect(view.getAllByRole('option')).toHaveLength(1);
  const option = view.getByTestId('precision-precise-d4');
  expect(option.textContent).toContain('Wall starts above d4');
  fireEvent.click(option);
  fireEvent.pointerLeave(view.getByTestId('precision-action-d4h'));
  expect(view.getByTestId('precision-wall-status').textContent).toBe(
    'Wall starts above d4. Blocks d4 to d5 and e4 to e5. Preview only. Place wall to confirm.'
  );
  for (const cell of ['d4', 'e4'])
    expect(
      view
        .getByTestId(`precision-action-${cell}h`)
        .getAttribute('data-preview-edge-top')
    ).toBe('true');
  fireEvent.click(view.getByRole('button', { name: 'Vertical wall' }));
  for (const cell of ['d4', 'd5'])
    expect(
      view
        .getByTestId(`precision-action-${cell}v`)
        .getAttribute('data-preview-edge-right')
    ).toBe('true');
  expect(view.getByTestId('precision-wall-status').textContent).toBe(
    'Wall starts to the right of d4. Blocks d4 to e4 and d5 to e5. Preview only. Place wall to confirm.'
  );
  expect(actions).toEqual([]);
  fireEvent.click(view.getByTestId('precision-wall-commit'));
  expect(actions).toEqual(['d4v']);
  view.unmount();
});
