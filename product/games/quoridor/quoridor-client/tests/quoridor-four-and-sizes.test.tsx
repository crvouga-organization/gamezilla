import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import { QuoridorBoard } from '@product/quoridor-client/quoridor-board';
import { quoridorBoardCells } from '@product/quoridor-client/quoridor-board-cells';
import { quoridorFrame } from '@product/quoridor-client/quoridor-frame';
import {
  quoridorFourGameClient,
  quoridorGameClient,
  quoridorHillGameClient,
} from '@product/quoridor-client/quoridor-game-client';
import {
  encodeQuoridor,
  newQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import { fireEvent } from '@solidjs/testing-library';

function mountWestTurn() {
  const position = encodeQuoridor(replayQuoridor('four', ['e2']));
  const actions: string[] = [];
  const view = render(() => (
    <TaskContext>
      <GamePreferencesDevice>
        <QuoridorBoard
          position={position}
          viewer="black"
          orientation="black"
          interactive
          syncKey={0}
          onAction={(action) => actions.push(action)}
          testId="west"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          sound={false}
        />
      </GamePreferencesDevice>
    </TaskContext>
  ));
  return { view, actions };
}

test('route comparison opens on the viewer and follows a different selected pawn without playing', () => {
  const { view, actions } = mountWestTurn();
  try {
    const trigger = view.getByTestId('compare-routes');
    fireEvent.click(trigger);
    expect(view.getByRole('dialog', { name: 'Compare routes' })).toBeDefined();
    expect(view.getByTestId('route-1')).toHaveAttribute('aria-pressed', 'true');
    expect(view.getByTestId('route-chart')).toHaveAccessibleName(
      /West gold diamond.*0, -1/
    );
    expect(view.getByText('West gold diamond trails by 1 step.')).toBeDefined();
    fireEvent.click(view.getByTestId('route-0'));
    expect(view.getByTestId('route-chart')).toHaveAccessibleName(
      /South red circle.*0, 1/
    );
    expect(view.getByText('South red circle leads by 1 step.')).toBeDefined();
    fireEvent.click(view.getByTestId('show-route'));
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByTestId('compare-routes')).toBe(trigger);
    expect(trigger).toHaveAccessibleName(/South red circle/);
    expect(view.getByTestId('west-action-e2')).toHaveAccessibleName(
      /shortest route for South red circle/
    );
    fireEvent.click(trigger);
    expect(view.getByTestId('route-0')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(view.getByTestId('route-0'));
    expect(view.queryByTestId('route-chart')).toBeNull();
    expect(trigger).toHaveAccessibleName('Compare routes');
    expect(view.getByTestId('west-action-e2')).not.toHaveAccessibleName(
      /shortest route/
    );
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('a proposed wall distinguishes unchanged routes from lengthened ones and past standings', () => {
  const { view, actions } = mountWestTurn();
  const press = (id: string) => fireEvent.click(view.getByTestId(id));
  try {
    press('west-coordinates');
    press('west-mode-h');
    press('west-action-e5h');
    press('compare-routes');
    expect(view.getByTestId('route-1')).toHaveAccessibleName(
      'West gold diamond distance stays at 8 with this wall'
    );
    expect(view.getByTestId('route-0')).toHaveAccessibleName(
      'South red circle distance 7 now, 8 with this wall'
    );
    expect(
      view.getByText('Before this wall, West gold diamond trails by 1 step.')
    ).toBeDefined();
    expect(view.getByTestId('route-chart')).toHaveAccessibleName(
      /West gold diamond.*0, -1/
    );
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('Four-Player frame names each seat’s opposite edge and marks goalDirection', () => {
  const frame = quoridorFrame('four');
  const opening = encodeQuoridor(newQuoridor('four'));
  expect(frame.turnStatus(opening, 'white', [], () => null)).toBe(
    'Your turn. Reach row 9.'
  );
  const westTurn = encodeQuoridor(replayQuoridor('four', ['e2']));
  expect(frame.turnStatus(westTurn, 'black', [], () => null)).toBe(
    'Your turn. Reach column i.'
  );
  const northTurn = encodeQuoridor(replayQuoridor('four', ['e2', 'b5']));
  expect(frame.turnStatus(northTurn, 'red', [], () => null)).toBe(
    'Your turn. Reach row 1.'
  );
  const eastTurn = encodeQuoridor(replayQuoridor('four', ['e2', 'b5', 'e8']));
  expect(frame.turnStatus(eastTurn, 'blue', [], () => null)).toBe(
    'Your turn. Reach column a.'
  );

  const westCells = quoridorBoardCells(
    replayQuoridor('four', ['e2']),
    'move',
    true
  );
  const i5 = westCells.find((cell) => cell.id === 'i5');
  expect(i5?.goal).toBe(true);
  expect(i5?.goalDirection).toBe('east');
  const eastCells = quoridorBoardCells(
    replayQuoridor('four', ['e2', 'b5', 'e8']),
    'move',
    true
  );
  const a5 = eastCells.find((cell) => cell.id === 'a5');
  expect(a5?.goal).toBe(true);
  expect(a5?.goalDirection).toBe('west');
});

test('renders 5x5 Mini and 7x7 Quick boards with accurate dimensions and hill center', () => {
  const miniHill = encodeQuoridor(newQuoridor('hill', { size: 5, walls: 3 }));
  const miniView = render(() => (
    <TaskContext>
      <GamePreferencesDevice>
        <QuoridorBoard
          position={miniHill}
          orientation="white"
          interactive
          syncKey={0}
          onAction={() => undefined}
          testId="mini-board"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          sound={false}
        />
      </GamePreferencesDevice>
    </TaskContext>
  ));
  const miniCells = miniView.container.querySelectorAll('[data-cell]');
  expect(miniCells).toHaveLength(25);
  const center = miniView.getByTestId('mini-board-action-c3');
  expect(center.getAttribute('data-goal')).toBe('true');
  expect(center.getAttribute('data-goal-direction')).toBe('center');
  expect(center.textContent).toBe('★');
  miniView.unmount();

  const quickClassic = encodeQuoridor(
    newQuoridor('classic', { size: 7, walls: 6 })
  );
  const quickView = render(() => (
    <TaskContext>
      <GamePreferencesDevice>
        <QuoridorBoard
          position={quickClassic}
          orientation="white"
          interactive
          syncKey={0}
          onAction={() => undefined}
          testId="quick-board"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          sound={false}
        />
      </GamePreferencesDevice>
    </TaskContext>
  ));
  expect(quickView.container.querySelectorAll('[data-cell]')).toHaveLength(49);
  expect(
    quickView.getByTestId('quick-board').getAttribute('aria-label')
  ).toContain('seven columns and seven rows');
  quickView.unmount();
});

test('frame exposes board size and wall count options and summarizes target', () => {
  const classic = quoridorGameClient.presentation.frame;
  const four = quoridorFourGameClient.presentation.frame;
  const hill = quoridorHillGameClient.presentation.frame;
  expect(classic.options.map((o) => o.id)).toEqual(['size', 'walls']);
  expect(four.options.map((o) => o.id)).toEqual(['size', 'walls']);
  expect(hill.options.map((o) => o.id)).toEqual(['size', 'walls']);

  const mini = encodeQuoridor(newQuoridor('classic', { size: 5, walls: 4 }));
  const sizeOption = present(classic.options[0], 'size option');
  const wallsOption = present(classic.options[1], 'walls option');
  expect(sizeOption.read(mini)).toBe('5');
  expect(wallsOption.read(mini)).toBe(4);
  expect(classic.target?.(mini)).toBe(
    '5×5 · 4 walls each · Reach the opposite row'
  );
  expect(four.target?.(encodeQuoridor(newQuoridor('four')))).toBe(
    '9×9 · 5 walls each · Reach the opposite edge'
  );
});

test('only the last pawn landing or wall anchor stays marked on replay', () => {
  const marked = (actions: string[]) =>
    quoridorBoardCells(replayQuoridor('classic', actions), 'move', false)
      .filter((cell) => cell.recent)
      .map((cell) => [cell.id, cell.recent]);
  expect(marked([])).toEqual([]);
  expect(marked(['e2'])).toEqual([['e2', 'e2']]);
  expect(marked(['e2', 'd6h'])).toEqual([['d6', 'd6h']]);
});
