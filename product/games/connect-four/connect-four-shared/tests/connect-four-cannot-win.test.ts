import { expect, test } from 'bun:test';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import {
  type ConnectFour,
  canStillConnect,
  dropDisc,
  legalColumns,
  newConnectFour,
  replayConnectFour,
} from '@product/connect-four-shared/connect-four';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';

const ONLY_FIRST_SIDE = '333156036234506001414025552016316'.split('');

// regression: connect-four-time-win-without-a-line
test('a side whose every line of four is blocked cannot win', () => {
  const at = connectFourRules.replay(ONLY_FIRST_SIDE, ONLY_FIRST_SIDE.length);
  expect(connectFourRules.canWin(at, 'black')).toBe(false);
  expect(connectFourRules.canWin(at, 'white')).toBe(true);
});

test('an open line does not help a side with too few discs left', () => {
  const full = replayConnectFour([
    6, 1, 3, 3, 4, 2, 1, 0, 2, 1, 2, 2, 6, 4, 4, 1, 3, 3, 1, 1, 6, 5, 4, 2, 4,
    2, 3, 5, 0, 3, 0, 5, 5, 6, 0, 0, 0, 6, 6, 5, 5,
  ]);
  expect(full.turn).toBe(2);
  expect(canStillConnect(full, 2)).toBe(true);
  expect(canStillConnect(full, 1)).toBe(false);
});

test('popping discs or playing a series always leaves both sides a chance', () => {
  for (const config of [
    { mode: 'pop-out', board: '7x6', targetWins: 1 },
    { mode: 'classic', board: '7x6', targetWins: 2 },
  ] as const) {
    const game = { ...newConnectFour(config), board: Array(42).fill(1) };
    expect(canStillConnect(game, 2)).toBe(true);
  }
});

function randomGame(random: () => number): readonly ConnectFour[] {
  const line = [newConnectFour()];
  for (let turn = 0; turn < 42; turn++) {
    const game = line.at(-1);
    if (game === undefined || game.result !== 0) return line;
    const columns = legalColumns(game);
    const next = dropDisc(
      game,
      columns[Math.floor(random() * columns.length)] ?? 0
    );
    if (next === null) throw new Error('an open column refused a disc');
    line.push(next);
  }
  return line;
}

test('whoever wins could still win at every earlier turn', () => {
  const { random } = createSeededRng(20_261_222);
  for (let round = 0; round < 200; round++) {
    const line = randomGame(random);
    const winner = line.at(-1)?.result;
    if (winner !== 1 && winner !== 2) continue;
    expect(line.every((game) => canStillConnect(game, winner))).toBe(true);
  }
});
