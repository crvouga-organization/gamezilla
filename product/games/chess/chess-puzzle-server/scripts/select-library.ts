// @io-wall-ok filesystem process
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  candidate,
  selectLibrary,
} from '@product/chess-puzzle-server/library-selection';
import {
  chessPackageRootFromLoadFileModule,
  resolveChessPuzzlesLoadFilePath,
} from '@product/chess-puzzle-server/load-file';
import { CHESS_LIBRARY_FILE } from '@product/chess-puzzle-server/load-file-constants';
import { lichessPuzzleSource } from '@product/chess-puzzle-shared/puzzle-records';
import { parse } from 'csv-parse/sync';

async function refresh(source: string): Promise<void> {
  const input = createReadStream(source);
  const starter = parse<{ id: string; fen: string; moves: string }>(
    await Bun.file(resolveChessPuzzlesLoadFilePath()).text(),
    { columns: true }
  );
  const candidates = [];
  let header = '';
  for await (const line of createInterface({
    input,
    crlfDelay: Infinity,
  })) {
    if (!header) {
      if (!lichessPuzzleSource.acceptsHeader(line.split(',')))
        throw new Error('Expected the Lichess puzzle CSV header');
      header = line;
      continue;
    }
    const row = candidate(line);
    if (row !== null) candidates.push(row);
  }
  const rows = selectLibrary(candidates, starter);
  if (rows.length !== 28_600)
    throw new Error('Incomplete chess puzzle library');
  const bytes = Bun.zstdCompressSync([header, ...rows, ''].join('\n'), {
    level: 15,
  });
  await Bun.write(
    join(chessPackageRootFromLoadFileModule(), CHESS_LIBRARY_FILE),
    bytes
  );
  process.stdout.write(
    `${rows.length} additional puzzles in ${bytes.byteLength} bytes\n`
  );
}

const source = process.argv[2];
if (!source)
  throw new Error('Usage: bun scripts/select-library.ts lichess_db_puzzle.csv');
await refresh(source);
