import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { PongBoardView } from '@product/pong-client/pong-board-view';
import { pongGameClient } from '@product/pong-client/pong-game-client';
import { PongJourney } from '@product/pong-client/pong-journey.example';
import { pongGameShared } from '@product/pong-shared/pong-game';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { renderOnDevice } from './render';

afterEach(cleanup);

test('preparing Pong before going offline leaves the first local court ready to play immediately', async () => {
  await pongGameClient.preloadMenu();
  const inputs: unknown[] = [];
  const props = boardArgs(pongGameShared.registration.rules.initial(), {
    interactive: true,
    simulation: {
      paused: false,
      stale: false,
      sides: ['white'],
      onInput: (side, input) => inputs.push([side, input]),
      onRelease: () => {},
    },
  });
  function LocalBoard() {
    const { Board } = pongGameClient.presentation.frame.createBoard({
      ...props,
      viewer: 'white',
      seats: [],
    });
    return <Board />;
  }
  const view = renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 1280, height: 720 }}>
      <Loading fallback="Downloading court">
        <LocalBoard />
      </Loading>
    </TaskContext>
  ));
  expect(view.queryByText('Downloading court')).toBeNull();
  const court = view.getByRole('application', { name: 'Pong court' });
  expect(view.queryByRole('slider', { name: 'Right paddle' })).toBeNull();
  fireEvent.keyDown(court, { key: 'ArrowUp' });
  expect(inputs).toEqual([['white', { kind: 'direction', direction: -1 }]]);
});

test('Pong returns the ball, preserves the court offline, restores input and scores', () => {
  const initialBoard = boardArgs('');
  const view = renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <PongJourney>
        {(position, simulation) => (
          <PongBoardView
            onBrowse={initialBoard.onBrowse}
            lastAction={initialBoard.lastAction}
            orientation={initialBoard.orientation}
            interactive={initialBoard.interactive}
            sound={initialBoard.sound}
            syncKey={initialBoard.syncKey}
            onAction={initialBoard.onAction}
            testId={initialBoard.testId}
            setup={initialBoard.setup}
            hand={initialBoard.hand}
            committed={initialBoard.committed}
            commitment={initialBoard.commitment}
            drawToAnswer={initialBoard.drawToAnswer}
            arrival={initialBoard.arrival}
            suggested={initialBoard.suggested}
            position={position()}
            simulation={simulation}
          />
        )}
      </PongJourney>
    </TaskContext>
  ));
  const court = view.getByRole('application', { name: 'Pong court' });
  const y = () =>
    Number(
      view.container
        .querySelector('rect[data-side="first"][data-controlled="true"]')
        ?.getAttribute('y')
    );
  const before = y();
  fireEvent.keyDown(court, { key: 'ArrowUp' });
  fireEvent.keyUp(court, { key: 'ArrowUp' });
  expect(y()).toBeLessThan(before);
  expect(view.getByTestId('pong-journey-returns').textContent).toBe(
    '1 returns'
  );
  fireEvent.click(view.getByRole('button', { name: /^Disconnect$/ }));
  const stopped = y();
  fireEvent.keyDown(court, { key: 'ArrowDown' });
  expect(y()).toBe(stopped);
  expect(court.getAttribute('data-interactive')).toBe('false');
  fireEvent.click(view.getByRole('button', { name: 'Restore connection' }));
  fireEvent.keyDown(court, { key: 'ArrowDown' });
  fireEvent.keyUp(court, { key: 'ArrowDown' });
  expect(y()).toBeGreaterThan(stopped);
  fireEvent.click(view.getByRole('button', { name: 'Advance three seconds' }));
  expect(view.getByTestId('pong-journey-points').textContent).toBe('1 points');
  expect(view.getByText('Left 1')).toBeDefined();
});
