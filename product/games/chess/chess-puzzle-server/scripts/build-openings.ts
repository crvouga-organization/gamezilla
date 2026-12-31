// @io-wall-ok process filesystem
import { createInterface } from 'node:readline';
import { OpeningArchive, packOpenings } from './opening-archive';

const usage = `Aggregate Lichess rated standard games from https://database.lichess.org (CC0).
Run from the repository root with one or more monthly files, zstd, GNU sort and gzip.

set -eo pipefail
cli=product/games/chess/chess-puzzle-server/scripts/build-openings.ts
zstd -dc lichess_db_standard_rated_*.pgn.zst | bun "$cli" count --stdin |
  LC_ALL=C sort --parallel=1 -S 64M | bun "$cli" pack --stdin | gzip -n -9 > openings.jsonl.gz

For January 2013, the compressed PGN's SHA-256 is
aa40b3671fa3cf1072eb182892cd90b0e1e003a4a5943492f64b77e7f3fd1635.
Compare with product/app-shell/app-shell-vite-server/assets/jan13-v1.jsonl.gz.
To replace it, update OPENING_EDITION to the first twelve gzip SHA-256 digits,
the sample labels and the direct counts. Set OPENING_BUCKETS before counting.
`;

async function main(command: string | undefined) {
  if (command === '--help') {
    process.stdout.write(usage);
    return;
  }
  if (process.argv[3] !== '--stdin' || process.stdin.isTTY)
    throw new Error('Pipe the archive or sorted counts to --stdin.\n' + usage);
  const source = process.stdin;
  const input = createInterface({ input: source, crlfDelay: Infinity });
  const output = Bun.stdout.writer();
  const batch = new OpeningArchive();
  function flush() {
    for (const row of batch.rows()) output.write(row + '\n');
  }

  switch (command) {
    case 'count': {
      let games = 0;
      for await (const line of input) {
        if (batch.add(line)) games++;
        if (batch.size >= 500_000) flush();
      }
      flush();
      process.stderr.write(`Counted ${games} games\n`);
      break;
    }
    case 'pack':
      for await (const file of packOpenings(input)) output.write(file + '\n');
      break;
    default:
      throw new Error(usage);
  }
  await output.flush();
}

await main(process.argv[2]);
