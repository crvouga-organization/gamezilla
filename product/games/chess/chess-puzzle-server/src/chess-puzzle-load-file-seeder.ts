import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type {
  DatabaseSeeder,
  DatabaseSeederContext,
} from '@platform/db-seed-shared/database-seeder';
import {
  readObjectBytes,
  readUtf8,
} from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { querySqlChunks } from '@platform/sql-shared/sql-batches';
import type { CatalogueRow } from '@product/game-puzzle-shared/puzzle-catalogue';
import { parse } from 'csv-parse/sync';
import { decompress } from 'fzstd';
import { insertPuzzleBatch } from './fast-path';
import {
  CHESS_LIBRARY_FILE,
  CHESS_PUZZLES_LOAD_FILE_RELATIVE,
} from './load-file-constants';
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

  async #starter(): Promise<Record<string, unknown>[]> {
    if (this.#only?.size === 0) return [];
    const text = await readUtf8(this.#loadFileStore, this.#loadFileKey);
    if (text === null) {
      throw new Error(`chess puzzle load file not found: ${this.#loadFileKey}`);
    }
    return parse<Record<string, unknown>>(text, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    }).filter(
      (row) =>
        this.#only === undefined ||
        this.#only.has(String(row['id'] ?? row['PuzzleId']))
    );
  }

  async #library(db: Pick<SqlTx, 'query'>): Promise<Record<string, string>[]> {
    if (this.#loadFileKey !== CHESS_PUZZLES_LOAD_FILE_RELATIVE) return [];
    const source = await readObjectBytes(
      this.#loadFileStore,
      CHESS_LIBRARY_FILE
    );
    if (source === null) return [];
    const rows = parse<Record<string, string>>(
      new TextDecoder().decode(decompress(source)),
      { columns: true, skip_empty_lines: true }
    );
    const existing = await querySqlChunks(rows, 5000, (batch) =>
      db.query(sql<{ id: string }>`
        SELECT id FROM chess_puzzles WHERE id IN (${join(batch.map((row) => row['PuzzleId'] ?? ''))})
      `)
    );
    const known = new Set(existing.map((row) => row.id));
    return rows.filter((row) => !known.has(row['PuzzleId'] ?? ''));
  }

  async ingest(ctx: DatabaseSeederContext): Promise<PuzzleIngestSummary> {
    const records = [
      ...(await this.#starter()),
      ...(await this.#library(ctx.sqlClient)),
    ];
    const tally = new PuzzleIngestTally();
    const rows: CatalogueRow[] = [];
    for (const record of records) {
      const row = tally.accept(record);
      if (row !== null) rows.push(row);
    }

    if (rows.length > 0) {
      await ctx.sqlClient.transaction(async (tx) => {
        for (const batch of batchesOf(rows, BATCH_SIZE)) {
          tally.recordInsert(
            await insertPuzzleBatch(tx, batch, { now: this.#now })
          );
        }
      });
    }
    return {
      parsedRows: records.length,
      validRows: tally.accepted,
      rowsInserted: tally.inserted,
      skipped: tally.skipped(),
    };
  }
}
