import { expect, test } from 'bun:test';
import { practiceGap } from '@platform/turn-game-shared/game-companion';
import { Chess } from 'chess.js';
import { type Level, levels, practiceMove } from '../src/practice-opponent';

const openings = [
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6',
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6',
  'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5',
  'e4 e6 d4 d5 Nc3 Bb4 e5 c5',
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6',
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5',
  'Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7',
];

function play(line: string, white: Level, black: Level, seed: number) {
  const game = new Chess();
  for (const move of line.split(' ')) game.move(move);
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let ply = 0; ply < 24 && !game.isGameOver(); ply++) {
    const move = practiceMove(
      game.fen(),
      game.turn() === 'w' ? white : black,
      'ellis',
      random
    );
    if (!move) throw new Error('No move for ' + game.fen());
    game.move(move);
  }
  return adjudicate(game);
}

function adjudicate(game: Chess) {
  if (game.isCheckmate()) return game.turn() === 'w' ? -1 : 1;
  if (game.isDraw()) return 0;
  const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let material = 0;
  for (const piece of game.board().flat()) {
    if (piece) material += value[piece.type] * (piece.color === 'w' ? 1 : -1);
  }
  return Math.abs(material) >= 3 ? Math.sign(material) : 0;
}

test('every practice level outscores its neighbour and displays the measured rating', () => {
  let rating = 800;
  const table = levels.map(({ key }, index) => {
    const lower = levels[index - 1];
    if (!lower) return { key, rating };
    const results = openings.flatMap((line, seed) => [
      play(line, key, lower.key, seed),
      -play(line, lower.key, key, seed),
    ]);
    const wins = results.filter((x) => x > 0).length;
    const losses = results.filter((x) => x < 0).length;
    const draws = results.length - wins - losses;
    const gap = practiceGap(wins, draws, losses);
    rating += gap;
    return { key, wins, draws, losses, gap, rating };
  });
  expect(
    table
      .slice(1)
      .map(({ key, wins, draws, losses, gap }) => [
        key,
        wins,
        draws,
        losses,
        gap,
      ])
  ).toEqual([
    ['learner', 9, 4, 3, 130],
    ['casual', 8, 7, 1, 150],
    ['steady', 6, 6, 4, 40],
    ['sharp', 7, 8, 1, 130],
    ['skilled', 1, 15, 0, 20],
    ['advanced', 3, 13, 0, 60],
    ['summit', 4, 11, 1, 60],
  ]);
  for (const row of table.slice(1)) expect(row.gap).toBeGreaterThan(0);
  expect(table.map(({ key, rating }) => ({ key, rating }))).toEqual([
    ...levels,
  ]);
}, 60000);
