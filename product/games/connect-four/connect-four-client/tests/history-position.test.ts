import { expect, test } from 'bun:test';
import {
  type ConnectFour,
  encodeConnectFour,
  newConnectFour,
  replayConnectFour,
} from '@libs/connect-four-shared-ts/connect-four';
import { DEFAULT_CONFIG } from '@libs/connect-four-shared-ts/connect-four-config';
import { replaySteps } from '@libs/connect-four-shared-ts/connect-four-variants';
import { connectFourPresentation } from '../src/connect-four-presentation';

function key(game: ConnectFour) {
  const value = connectFourPresentation.historyPositionKey?.(
    encodeConnectFour(game)
  );
  if (!value) throw new Error('Missing Connect Four history position key');
  return value;
}

test('independent drops transpose but swapping disc colors changes the key', () => {
  const position = key(replayConnectFour([0, 1, 2, 3]));
  expect(key(replayConnectFour([2, 3, 0, 1]))).toBe(position);
  expect(key(replayConnectFour([1, 0, 2, 3]))).not.toBe(position);
});

test('empty boards retain the game mode, dimensions and series target', () => {
  const keys = new Set<string>();
  for (const mode of ['classic', 'pop-out'] as const) {
    for (const board of ['7x6', '8x7', '9x7-5'] as const) {
      for (const targetWins of [1, 2, 3] as const) {
        keys.add(key(newConnectFour({ mode, board, targetWins })));
      }
    }
  }
  expect(keys.size).toBe(18);
});

test('round two remembers the score but forgets how the round was won', () => {
  function roundTwo(...columns: number[]) {
    const game = replaySteps(
      { ...DEFAULT_CONFIG, targetWins: 2 },
      columns.map((column) => ({ kind: 'drop', column }))
    );
    expect(game.round).toBe(2);
    expect(game.roundMoves).toBe(0);
    return key(game);
  }
  const redWin = roundTwo(0, 6, 1, 6, 2, 6, 3);
  expect(roundTwo(0, 1, 0, 1, 0, 1, 0)).toBe(redWin);
  expect(roundTwo(6, 0, 6, 1, 6, 2, 5, 3)).not.toBe(redWin);
});

test('Pop Out cycles count toward both move and series round limits', () => {
  const config = { ...DEFAULT_CONFIG, mode: 'pop-out', targetWins: 2 } as const;
  const cycle = [
    { kind: 'drop', column: 0 },
    { kind: 'drop', column: 1 },
    { kind: 'pop', column: 0 },
    { kind: 'pop', column: 1 },
  ] as const;
  const start = newConnectFour(config);
  expect(key(replaySteps(config, cycle))).not.toBe(key(start));
  const cyclesPerDraw = (2 * start.board.length) / cycle.length;
  const draw = Array.from({ length: cyclesPerDraw }, () => cycle).flat();
  const twoDraws = replaySteps(config, [...draw, ...draw]);
  expect(twoDraws.round).toBe(3);
  expect(twoDraws.turn).toBe(start.turn);
  expect(twoDraws.scores).toEqual(start.scores);
  expect(key(twoDraws)).not.toBe(key(start));
});
