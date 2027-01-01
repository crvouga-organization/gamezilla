import { expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { connectFourGameClient } from '@product/connect-four-client/connect-four-game-client';
import { connectFourGameShared } from '@product/connect-four-shared/connect-four-game';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { Loading } from 'solid-js';
import { renderOnDevice } from './render';

test('the first Connect Four drop works as soon as the menu finishes loading', async () => {
  await connectFourGameClient.preloadMenu();

  const actions: string[] = [];
  const props = boardArgs(connectFourGameShared.registration.rules.initial(), {
    interactive: true,
    onAction: (action) => actions.push(action),
  });
  function LocalBoard() {
    const { Board } = connectFourGameClient.presentation.frame.createBoard({
      ...props,
      viewer: 'white',
      seats: [],
    });
    return <Board />;
  }
  const view = renderOnDevice({}, () => (
    <TaskContext scope="content" viewport={{ width: 1280, height: 720 }}>
      <Loading fallback="Downloading board">
        <LocalBoard />
      </Loading>
    </TaskContext>
  ));
  expect(view.queryByText('Downloading board')).toBeNull();
  view.getByTestId('game-session-board-column-4').click();
  expect(actions).toEqual(['3']);
});
