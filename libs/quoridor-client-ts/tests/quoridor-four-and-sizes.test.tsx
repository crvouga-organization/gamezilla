import { expect, test } from 'bun:test';
import { GamePreferencesDevice } from '@libs/game-menu-client-ts/game-preferences-device';
import { QuoridorBoard } from '@libs/quoridor-client-ts/quoridor-board';
import { quoridorBoardCells } from '@libs/quoridor-client-ts/quoridor-board-cells';
import { quoridorFrame } from '@libs/quoridor-client-ts/quoridor-frame';
import {
  quoridorFourGameClient,
  quoridorGameClient,
  quoridorHillGameClient,
} from '@libs/quoridor-client-ts/quoridor-game-client';
import {
  encodeQuoridor,
  newQuoridor,
  replayQuoridor,
} from '@libs/quoridor-shared-ts/quoridor';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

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
