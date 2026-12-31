import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import {
  candidate,
  selectLibrary,
} from '@product/chess-puzzle-server/library-selection';
import {
  chessPackageRootFromLoadFileModule,
  resolveChessPuzzlesLoadFilePath,
} from '@product/chess-puzzle-server/load-file';
import { CHESS_LIBRARY_FILE } from '@product/chess-puzzle-server/load-file-constants';
import { CHESS_PUZZLE_THEMES } from '@product/chess-puzzle-shared/chess-puzzle-themes';
import { validatePuzzleRecord } from '@product/chess-puzzle-shared/puzzle-records';
import { parse } from 'csv-parse/sync';

const example =
  'Abc12,6Qk/p1p3pp/4N3/1p6/2q1r1n1/2B5/PP4PP/3R1R1K b - - 0 28,h8g8 f1f8,598,75,99,5000,mate mateIn1,,';

test('selection is stable across input order, preserves existing positions and rejects weak or illegal lines', () => {
  const candidates = [
    example,
    example.replace('Abc12', 'Zzz99'),
    example.replace('Abc12', 'Bad01').replace('f1f8', 'a1a2'),
    ...['75,20,5000', '200,99,5000', '75,99,1'].map((quality, i) =>
      example.replace('Abc12', `Low0${i}`).replace('75,99,5000', quality)
    ),
  ]
    .map(candidate)
    .filter((row) => row !== null);
  expect(candidates).toHaveLength(3);
  expect(selectLibrary(candidates, [])).toEqual([example]);
  expect(selectLibrary(candidates.reverse(), [])).toEqual([example]);
  expect(
    selectLibrary(candidates, [
      { id: 'other', fen: example.split(',')[1] ?? '', moves: 'h8g8 f1f8' },
    ])
  ).toEqual([]);
});

test('every shipped puzzle is legal and the chess rules accept the entire stated solution', async () => {
  const base = await Bun.file(resolveChessPuzzlesLoadFilePath()).text();
  const source = await Bun.file(
    join(chessPackageRootFromLoadFileModule(), CHESS_LIBRARY_FILE)
  ).bytes();
  const puzzles = [
    base,
    new TextDecoder().decode(Bun.zstdDecompressSync(source)),
  ].flatMap((csv) =>
    parse<Record<string, string>>(csv, {
      columns: true,
      skip_empty_lines: true,
    })
  );
  const ids = new Set<string>();
  const positions = new Set<string>();
  const themes = new Set<string>();
  const counts = new Map<number, number>();
  for (const record of puzzles) {
    const result = validatePuzzleRecord(record);
    if (!result.ok) throw new Error(`${result.id}: ${result.detail}`);
    const { id, fen, moves, positionKey, rating, themes: tags } = result.puzzle;
    let position = fen;
    for (const move of moves) {
      const next = chessTurnGame.rules.play(position, move, '', []);
      if (next === null) throw new Error(`${id}: illegal move ${move}`);
      position = next.position;
    }
    ids.add(id);
    positions.add(positionKey);
    for (const tag of tags) themes.add(tag);
    const band = Math.floor(rating / 200);
    counts.set(band, (counts.get(band) ?? 0) + 1);
  }
  expect(ids.size).toBe(puzzles.length);
  expect(positions.size).toBe(puzzles.length);
  expect(ids.size).toBe(30_600);
  expect(CHESS_PUZZLE_THEMES.filter((t) => !themes.has(t))).toEqual([]);
  for (let band = 2; band <= 14; band++)
    expect(counts.get(band) ?? 0).toBeGreaterThanOrEqual(2200);
}, 300_000);
