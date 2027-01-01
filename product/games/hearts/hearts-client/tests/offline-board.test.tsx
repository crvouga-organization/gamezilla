import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { heartsGameClient } from '@product/hearts-client/hearts-game-client';
import { heartsGameShared } from '@product/hearts-shared/hearts-game';
import { Loading } from 'solid-js';

test('the first Hearts pass works as soon as the menu finishes loading', async () => {
  await heartsGameClient.preloadMenu();

  const actions: string[] = [];
  const props = boardArgs(heartsGameShared.registration.rules.initial(), {
    interactive: true,
    hand: '2C3C4C5C6C7C8C9CTCJCQCKCAC',
    onAction: (action) => actions.push(action),
  });
  function LocalBoard() {
    const { Board } = heartsGameClient.presentation.frame.createBoard({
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
  for (const card of ['AC', 'KC', 'QC'])
    view.getByTestId('game-session-board-card-' + card).click();
  view.getByTestId('game-session-board-pass').click();
  expect(actions).toEqual(['QCKCAC']);
});
