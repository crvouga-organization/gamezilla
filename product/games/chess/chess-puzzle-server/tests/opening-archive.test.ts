import { expect, test } from 'bun:test';
import { positionPartOf } from '@product/chess-rules-shared/fen';
import { openingBucket } from '@product/chess-rules-shared/opening-position';
import { Chess } from 'chess.js';
import { OpeningArchive, packOpenings } from '../scripts/opening-archive';

const games = [
  '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0',
  '1. e4 { [%clk 0:02:59] } 1... e5 2. Bc4 Nc6 3. Nf3 Nf6 0-1',
  '1. d4 d5 1/2-1/2',
];

async function build(lines: string[]) {
  const archive = new OpeningArchive();
  for (const line of lines) archive.add(line);
  return Array.fromAsync(packOpenings([...archive.rows()].sort(), 1));
}

function repliesAt(files: readonly string[], key: string): unknown {
  const bucket = JSON.parse(files[openingBucket(key)] ?? '');
  if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket))
    throw new Error('Expected an opening bucket keyed by position');
  return Reflect.get(bucket, key);
}

async function position(line: string) {
  const board = new Chess();
  if (line) board.loadPgn(line);
  return repliesAt(await build(games), positionPartOf(board.fen()));
}

test('deterministic across game order and independent batches', async () => {
  expect(await build(games)).toEqual(await build(games.toReversed()));
  const rows = games.flatMap((game) => {
    const batch = new OpeningArchive();
    batch.add(game);
    return [...batch.rows()];
  });
  expect(await Array.fromAsync(packOpenings(rows.sort(), 1))).toEqual(
    await build(games)
  );
});

test('counts agree with the move text, including transpositions and draws', async () => {
  expect(await position('')).toEqual([
    ['d2d4', 0, 1, 0],
    ['e2e4', 1, 0, 1],
  ]);
  expect(await position('1. e4')).toEqual([['e7e5', 1, 0, 1]]);
  expect(await position('1. e4 e5 2. Nf3 Nc6 3. Bc4')).toEqual([
    ['f8c5', 1, 0, 0],
    ['g8f6', 0, 0, 1],
  ]);
});

test('invalid or unfinished games never contribute a partial prefix', async () => {
  expect(
    await build([
      ...games,
      '',
      '1. e4 e5 2. e4 1-0',
      '1. e4 *',
      '1. { e4 0-1',
      '1. e4 -- 1-0',
      '1. e4 0-1 1-0',
      '1. ' + 'x'.repeat(100000) + ' 1-0',
    ])
  ).toEqual(await build(games));
});

test('a repeated position counts only its first reply per game', () => {
  const archive = new OpeningArchive();
  archive.add('1. Nf3 Nf6 2. Ng1 Ng8 3. e4 1-0');
  expect([...archive.rows()]).toHaveLength(4);
});

test('long disambiguation in early exports still resolves to a legal move', async () => {
  const stem = '1. e4 Nf6 2. e5 Nd5 3. c4 Nb4 4. a3 ';
  expect(await build([stem + 'Nb4c6 1-0'])).toEqual(
    await build([stem + 'N4c6 1-0'])
  );
});

test('the minimum applies to the merged position and retains rare replies', async () => {
  const rows: string[] = [];
  for (let i = 0; i < 20; i++) {
    const part = new OpeningArchive();
    part.add(i === 0 ? '1. d4 d5 1-0' : '1. e4 e5 0-1');
    rows.push(...part.rows());
  }
  const files = await Array.fromAsync(packOpenings(rows.sort()));
  const board = new Chess();
  const start = positionPartOf(board.fen());
  expect(repliesAt(files, start)).toEqual([
    ['d2d4', 1, 0, 0],
    ['e2e4', 0, 0, 19],
  ]);
  board.move('e4');
  const e4 = positionPartOf(board.fen());
  expect(repliesAt(files, e4)).toBeUndefined();
});
