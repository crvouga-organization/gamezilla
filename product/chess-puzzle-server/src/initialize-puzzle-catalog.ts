import { chessDaily } from '@product/chess-puzzle-shared/chess-daily-puzzles';
import { puzzleCatalogueChannels } from '@product/game-puzzle-shared/puzzle-catalogue';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { connectPostgresProbe } from '@platform/sql-client-postgres-server/ping';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import {
  ChessPuzzleLoadFileSeeder,
  type PuzzleIngestSummary,
} from './chess-puzzle-load-file-seeder';

export type PuzzleCatalogPorts = {
  readonly loadFileStore: ObjectStore;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly pubsub: PubSub | null;
  readonly connectionRetryTimers?: Pick<Timers, 'setTimeout'>;
};

export class InitializePuzzleCatalog {
  constructor(
    private readonly db: SqlClient,
    private readonly ports: PuzzleCatalogPorts
  ) {}

  async run(): Promise<PuzzleIngestSummary | null> {
    const timers = this.ports.connectionRetryTimers;
    const summary =
      timers === undefined
        ? await this.#loadOnce()
        : await connectPostgresProbe(() => this.#loadOnce(), timers);
    if (summary !== null && summary.rowsInserted > 0) {
      await notifyChannels({
        sql: this.db,
        pubsub: this.ports.pubsub,
        topics: puzzleCatalogueChannels(),
        tables: ['chess_puzzles'],
        now: this.ports.clock.now,
        label: 'initialize-puzzle-catalog',
      });
    }
    return summary;
  }

  async #loadOnce(): Promise<PuzzleIngestSummary | null> {
    const [activeOrDeletedPuzzle] = await this.db.query(sql<{ id: string }>`
      SELECT id FROM chess_puzzles ORDER BY id ASC LIMIT 1
    `);
    if (activeOrDeletedPuzzle !== undefined) return this.#addDailyPuzzles();

    const summary = await new ChessPuzzleLoadFileSeeder({
      loadFileStore: this.ports.loadFileStore,
      now: this.ports.clock.now,
    }).ingest({ sqlClient: this.db, logger: this.ports.logger });
    if (summary.validRows === 0) {
      throw new Error(
        'The initial chess puzzle catalog contains no valid puzzles'
      );
    }
    return summary;
  }

  async #addDailyPuzzles(): Promise<PuzzleIngestSummary | null> {
    const ids = [...new Set(chessDaily.flatMap((season) => season.puzzleIds))];
    const [live] = await this.db.query(sql<{ id: string }>`
      SELECT id FROM chess_puzzles WHERE deleted_at IS NULL
      ORDER BY id ASC LIMIT 1
    `);
    if (live === undefined) return null;
    const known = await this.db.query(sql<{ id: string }>`
      SELECT id FROM chess_puzzles WHERE id IN (${join(ids.map((id) => sql`${id}`))})
    `);
    const missing = new Set(ids);
    for (const row of known) missing.delete(row.id);
    if (missing.size === 0) return null;
    const summary = await new ChessPuzzleLoadFileSeeder({
      loadFileStore: this.ports.loadFileStore,
      now: this.ports.clock.now,
      only: missing,
    }).ingest({ sqlClient: this.db, logger: this.ports.logger });
    return summary.rowsInserted === 0 ? null : summary;
  }
}
