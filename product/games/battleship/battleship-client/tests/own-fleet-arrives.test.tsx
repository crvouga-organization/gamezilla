import { afterEach, expect, test } from 'bun:test';
import { BattleshipBoard } from '@product/battleship-client/battleship-board';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

function openBoard(viewer: 'white' | null) {
  const [setup, setSetup] = createSignal<string | null>(null);
  renderBoard(() => (
    <BattleshipBoard
      position={encodeBattleshipPosition(['f10:hit', 'a2:miss'])}
      orientation="white"
      viewer={viewer}
      seats={[
        { side: 'white', name: 'Avery' },
        { side: 'black', name: 'Morgan' },
      ]}
      interactive={false}
      sound={false}
      syncKey={0}
      setup={setup()}
      hand={null}
      committed={[]}
      commitment={null}
      testId="board"
      onAction={() => undefined}
    />
  ));
  return {
    commands: () =>
      [...byTestId('board').querySelectorAll('button:not([data-cell])')]
        .map((button) => button.textContent)
        .filter((words) => words.length > 1),
    arrive: () => {
      setSetup(FLEET);
      flush();
    },
  };
}

// regression: battleship-board-changes-when-own-ships-arrive
test('a player whose ships are still loading already has their own boards and commands', () => {
  const board = openBoard('white');
  const before = board.commands();
  expect(before).toEqual(['Your fleet', 'Targeting', 'Show likely spots']);
  board.arrive();
  expect(board.commands()).toEqual(before);
});

test('someone who only watches sees whose waters they are', () => {
  expect(openBoard(null).commands().slice(0, 2)).toEqual(['Avery', 'Morgan']);
});
