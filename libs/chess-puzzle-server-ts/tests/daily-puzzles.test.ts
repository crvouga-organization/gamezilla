import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { chessPackageRootFromLoadFileModule } from '@libs/chess-puzzle-server-ts/load-file';
import { CHESS_PUZZLES_LOAD_FILE_RELATIVE } from '@libs/chess-puzzle-server-ts/load-file-constants';
import { chessDaily } from '@libs/chess-puzzle-shared-ts/chess-daily-puzzles';
import { present } from '@pkgs/assert-root-shared-ts/present';

test('chess days are of moderate difficulty and are all in the shipped load file', async () => {
  const text = await Bun.file(
    join(chessPackageRootFromLoadFileModule(), CHESS_PUZZLES_LOAD_FILE_RELATIVE)
  ).text();
  const rows = new Map(
    text
      .split('\n')
      .slice(1)
      .map((line) => line.split(',') as string[])
      .map((cells) => [
        cells[0] ?? '',
        { moves: (cells[2] ?? '').split(' '), rating: Number(cells[3]) },
      ])
  );
  const unfit = present(chessDaily[0], 'first season').puzzleIds.filter(
    (id) => {
      const row = rows.get(id);
      return (
        row === undefined ||
        row.rating < 1000 ||
        row.rating >= 1600 ||
        row.moves.length < 4
      );
    }
  );
  expect(unfit).toEqual([]);
});
