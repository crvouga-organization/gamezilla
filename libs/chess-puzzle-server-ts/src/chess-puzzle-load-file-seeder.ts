import type { CatalogueRow } from '@libs/game-puzzle-shared-ts/puzzle-catalogue';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type {
  DatabaseSeeder,
  DatabaseSeederContext,
} from '@pkgs/db-migrate-shared-ts/database-seeder';
import { readUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { parse } from 'csv-parse/sync';
import { insertPuzzleBatch } from './fast-path';
import { CHESS_PUZZLES_LOAD_FILE_RELATIVE } from './load-file-constants';
import type { PuzzleSkipReason } from './puzzle-ingest';
import { PuzzleIngestTally } from './puzzle-ingest';

const BATCH_SIZE = 250;

export type ChessPuzzleLoadFileSeederArgs = {
  readonly loadFileStore: ObjectStore;
  readonly loadFileKey?: string;
  readonly now: Clock['now'];
  readonly only?: ReadonlySet<string>;
};

export type PuzzleIngestSummary = {
  readonly parsedRows: number;
  readonly validRows: number;
  readonly rowsInserted: number;
  readonly skipped: Readonly<Record<PuzzleSkipReason, number>>;
};

function batchesOf<T>(items: readonly T[], size: number): T[][] {
  assert.positiveInteger(size, 'puzzle batch size must be a positive integer');
  const batchCount = Math.ceil(items.length / size);
  assert.nonNegativeInteger(
    batchCount,
    'puzzle batch count must be a non-negative integer'
  );
  return Array.from({ length: batchCount }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );
}

export class ChessPuzzleLoadFileSeeder implements DatabaseSeeder {
  readonly #loadFileStore: ObjectStore;
  readonly #loadFileKey: string;
  readonly #now: Clock['now'];
  readonly #only: ReadonlySet<string> | undefined;

  constructor(args: ChessPuzzleLoadFileSeederArgs) {
    const loadFileKey = args.loadFileKey ?? CHESS_PUZZLES_LOAD_FILE_RELATIVE;
    assert.nonEmptyString(
      loadFileKey,
      'chess puzzle loadFileKey must be non-empty'
    );
    assert.ok(
      typeof args.now === 'function',
      'chess puzzle seeder clock must be a function'
    );
    this.#loadFileStore = args.loadFileStore;
    this.#loadFileKey = loadFileKey;
    this.#now = args.now;
    this.#only = args.only;
  }

  async seed(ctx: DatabaseSeederContext): Promise<void> {
    const summary = await this.ingest(ctx);
    ctx.logger.info('chess-puzzle-load-file: seed complete', {
      loadFileKey: this.#loadFileKey,
      ...summary,
    });
  }

  async ingest(ctx: DatabaseSeederContext): Promise<PuzzleIngestSummary> {
    return ctx.sqlClient.transaction((tx) => this.#ingestInTransaction(tx));
  }

  async #ingestInTransaction(tx: SqlTx): Promise<PuzzleIngestSummary> {
    const text = await readUtf8(this.#loadFileStore, this.#loadFileKey);
    if (text === null) {
      throw new Error(`chess puzzle load file not found: ${this.#loadFileKey}`);
    }
    const records = parse<Record<string, unknown>>(text, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    });

    const tally = new PuzzleIngestTally();
    const rows: CatalogueRow[] = [];
    for (const record of records) {
      const row = tally.accept(record);
      if (row !== null && this.#only?.has(row.id) !== false) rows.push(row);
    }

    for (const batch of batchesOf(rows, BATCH_SIZE)) {
      const outcome = await insertPuzzleBatch(tx, batch, {
        now: this.#now,
      });
      tally.recordInsert(outcome);
    }
    return {
      parsedRows: records.length,
      validRows: tally.accepted,
      rowsInserted: tally.inserted,
      skipped: tally.skipped(),
    };
  }
}
