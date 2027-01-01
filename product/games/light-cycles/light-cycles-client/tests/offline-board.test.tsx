import { expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { lightCyclesTrioClient } from '@product/light-cycles-client/light-cycles-game-client';
import { lightCyclesTrioShared } from '@product/light-cycles-shared/light-cycles-game';
import { fireEvent } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { renderInDevice } from './render-in-device';

test('the first Light Cycles turn works as soon as the menu finishes loading', async () => {
  await lightCyclesTrioClient.preloadMenu();

  const actions: unknown[] = [];
  const props = boardArgs(lightCyclesTrioShared.registration.rules.initial(), {
    interactive: true,
    simulation: {
      paused: false,
      stale: false,
      sides: ['white'],
      onInput: (side, input) => actions.push([side, input]),
      onRelease: () => {},
    },
  });
  function LocalBoard() {
    const { Board } = lightCyclesTrioClient.presentation.frame.createBoard({
      ...props,
      viewer: 'white',
      seats: [],
    });
    return <Board />;
  }
  const view = renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 1280, height: 720 }}>
      <Loading fallback="Downloading board">
        <LocalBoard />
      </Loading>
    </TaskContext>
  ));
  expect(view.queryByText('Downloading board')).toBeNull();
  fireEvent.keyDown(view.getByTestId('game-session-board-arena'), {
    key: 'ArrowUp',
  });
  expect(actions).toEqual([['white', { round: 1, heading: 'up' }]]);
});
