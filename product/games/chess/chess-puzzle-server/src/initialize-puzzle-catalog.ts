import { chessDaily } from '@libs/chess-puzzle-shared-ts/chess-daily-puzzles';
import { puzzleCatalogueChannels } from '@libs/game-puzzle-shared-ts/puzzle-catalogue';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { connectPostgresProbe } from '@pkgs/sql-client-postgres-server-ts/ping';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { notifyChannels } from '@pkgs/sync-engine-server-ts/notify-channels';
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

export type PuzzleCatalogSession = {
  readonly sqlClient: SqlClient;
  readonly close: () => Promise<void>;
};

export type RunInitializePuzzleCatalogDeps = Omit<
  PuzzleCatalogPorts,
  'connectionRetryTimers'
> & {
  readonly openSession: () => PuzzleCatalogSession;
  readonly timers: Pick<Timers, 'setTimeout'>;
};

async function closeCatalogSessionAfterFailure(
  session: PuzzleCatalogSession,
  error: unknown
): Promise<never> {
  try {
    await session.close();
  } catch (closeError: unknown) {
    throw new AggregateError(
      [error, closeError],
      'initialize-puzzle-catalog failed and closing its pool also failed'
    );
  }
  throw error;
}

export async function runInitializePuzzleCatalog(
  deps: RunInitializePuzzleCatalogDeps
): Promise<PuzzleIngestSummary | null> {
  return connectPostgresProbe(async () => {
    const session = deps.openSession();
    let summary: PuzzleIngestSummary | null;
    try {
      summary = await new InitializePuzzleCatalog(session.sqlClient, {
        loadFileStore: deps.loadFileStore,
        clock: deps.clock,
        logger: deps.logger,
        pubsub: deps.pubsub,
      }).run();
    } catch (error: unknown) {
      return await closeCatalogSessionAfterFailure(session, error);
    }
    await session.close();
    return summary;
  }, deps.timers);
}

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
