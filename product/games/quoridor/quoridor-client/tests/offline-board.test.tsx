import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { quoridorHillGameClient } from '@product/quoridor-client/quoridor-game-client';
import { quoridorHillGameShared } from '@product/quoridor-shared/quoridor-game';
import { Loading } from 'solid-js';

test('the first Quoridor move works as soon as the menu finishes loading', async () => {
  await quoridorHillGameClient.preloadMenu();

  const actions: string[] = [];
  const props = boardArgs(quoridorHillGameShared.registration.rules.initial(), {
    interactive: true,
    onAction: (action) => actions.push(action),
  });
  function LocalBoard() {
    const { Board } = quoridorHillGameClient.presentation.frame.createBoard({
      ...props,
      viewer: 'white',
      seats: [],
    });
    return <Board />;
  }
  const view = renderWithI18n(() => (
    <GamePreferencesDevice>
      <TaskContext scope="content" viewport={{ width: 1280, height: 720 }}>
        <Loading fallback="Downloading board">
          <LocalBoard />
        </Loading>
      </TaskContext>
    </GamePreferencesDevice>
  ));
  expect(view.queryByText('Downloading board')).toBeNull();
  view.getByTestId('game-session-board-action-e2').click();
  expect(actions).toEqual(['e2']);
});
