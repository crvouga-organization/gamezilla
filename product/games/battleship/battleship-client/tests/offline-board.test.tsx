import { expect, test } from 'bun:test';
import { battleshipGameClient } from '@product/battleship-client/battleship-game-client';
import { battleshipGameShared } from '@product/battleship-shared/battleship-game';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { Loading } from 'solid-js';
import { renderBoard } from './render';

test('preparing Battleship downloads both boards before fleet practice starts', async () => {
  await battleshipGameClient.preloadMenu();
  const { SetupBoard, frame } = battleshipGameClient.presentation;
  if (!SetupBoard) throw new Error('Battleship needs a placement board');
  const changes: string[] = [];
  function TargetPractice() {
    const props = boardArgs(battleshipGameShared.registration.rules.initial());
    const { Board } = frame.createBoard({
      ...props,
      viewer: 'white',
      seats: [],
    });
    return <Board />;
  }
  const view = renderBoard(() => (
    <Loading fallback="Downloading boards">
      <SetupBoard
        setup=""
        side="white"
        locked={false}
        testId="fleet"
        onChange={(setup) => changes.push(setup)}
      />
      <TargetPractice />
    </Loading>
  ));
  expect(view.queryByText('Downloading boards')).toBeNull();
  view.getByTestId('fleet-cell-a1').click();
  expect(changes).toEqual(['fleet:carrier@a1h']);
  expect(view.getByTestId('game-session-board-target-f10')).toBeDefined();
});
