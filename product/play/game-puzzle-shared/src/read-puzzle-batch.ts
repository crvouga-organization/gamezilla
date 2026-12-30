import sql, { join } from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import {
  flattenPuzzleRatingArgs,
  type RatePuzzleAttemptArgs,
  type SinglePuzzleRatingArgs,
} from './batch-puzzle-rating';
import { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import { puzzleOutcomeId, puzzleRatingEventId } from './rating-event';
import type { RecordedMoveRow } from './recorded-play';

export type CatalogueRow = {
  readonly id: string;
  readonly fen: unknown;
  readonly rating: unknown;
  readonly rating_deviation: unknown;
  readonly moves: unknown;
};

export type MoveWithPuzzleRow = RecordedMoveRow & {
  readonly puzzle_id: string;
};

export type OutcomeWithIdRow = {
  readonly id: string;
  readonly puzzle_id: string;
  readonly kind: string;
};

export type ProfileWithIdRow = {
  readonly id: string;
  readonly rating: number | null;
  readonly rating_deviation: number | null;
  readonly volatility_micros: number | null;
};

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function isArray<T>(value: unknown): value is T[] {
  return Array.isArray(value);
}

function readBatchCatalogue(tx: MutationDb, puzzleIds: readonly string[]) {
  return rememberRead(
    tx,
    `rate-puzzle:batch:catalogue:${puzzleIds.join(',')}`,
    () =>
      tx.query(sql<CatalogueRow>`
        SELECT id, fen, rating, rating_deviation, moves
        FROM chess_puzzles
        WHERE id IN (${join(puzzleIds.map((id) => sql`${id}`))}) AND deleted_at IS NULL
      `),
    isArray<CatalogueRow>
  );
}

function readBatchRated(tx: MutationDb, eventIds: readonly string[]) {
  return rememberRead(
    tx,
    `rate-puzzle:batch:rated:${eventIds.join(',')}`,
    () =>
      tx.query(sql<{ readonly id: string }>`
        SELECT id FROM chess_puzzle_rating_events
        WHERE id IN (${join(eventIds.map((id) => sql`${id}`))})
      `),
    isArray<{ readonly id: string }>
  );
}

function readBatchMoves(
  tx: MutationDb,
  ownerId: string,
  puzzleIds: readonly string[]
) {
  return rememberRead(
    tx,
    `rate-puzzle:batch:moves:${ownerId}:${puzzleIds.join(',')}`,
    () =>
      tx.query(sql<MoveWithPuzzleRow>`
        SELECT puzzle_id, kind, uci, "at"
        FROM chess_puzzle_interactions
        WHERE owner_id = ${ownerId}
          AND puzzle_id IN (${join(puzzleIds.map((id) => sql`${id}`))})
          AND deleted_at IS NULL
        ORDER BY activity_order ASC NULLS LAST, id ASC
      `),
    isArray<MoveWithPuzzleRow>
  );
}

function readBatchOutcomes(tx: MutationDb, outcomeIds: readonly string[]) {
  return rememberRead(
    tx,
    `rate-puzzle:batch:outcome:${outcomeIds.join(',')}`,
    () =>
      tx.query(sql<OutcomeWithIdRow>`
        SELECT id, puzzle_id, kind FROM chess_puzzle_interactions
        WHERE id IN (${join(outcomeIds.map((id) => sql`${id}`))})
      `),
    isArray<OutcomeWithIdRow>
  );
}

function readBatchProfiles(tx: MutationDb, profileIds: readonly string[]) {
  return rememberRead(
    tx,
    `rate-puzzle:batch:profile:${profileIds.join(',')}`,
    () =>
      tx.query(sql<ProfileWithIdRow>`
        SELECT id, rating, rating_deviation, volatility_micros
        FROM chess_puzzle_profiles
        WHERE id IN (${join(profileIds.map((id) => sql`${id}`))}) AND deleted_at IS NULL
      `),
    isArray<ProfileWithIdRow>
  );
}

function readBatchLookups(
  tx: MutationDb,
  ownerId: string,
  entries: readonly SinglePuzzleRatingArgs[]
) {
  const puzzleIds = unique(entries.map((entry) => entry.puzzleId));
  const eventIds = unique(
    entries.map((entry) => puzzleRatingEventId(ownerId, entry.puzzleId))
  );
  const outcomeIds = unique(
    entries.map((entry) => puzzleOutcomeId(ownerId, entry.attemptKey))
  );
  const profileIds = unique(
    entries.map((entry) =>
      puzzleOwnerKey(puzzleNamespaceOf(entry.puzzleId), ownerId)
    )
  );
  return [
    readBatchCatalogue(tx, puzzleIds),
    readBatchRated(tx, eventIds),
    readBatchMoves(tx, ownerId, puzzleIds),
    readBatchOutcomes(tx, outcomeIds),
    readBatchProfiles(tx, profileIds),
  ] as const;
}

export function readBatchPuzzleRatingsAhead(
  tx: MutationDb,
  args: RatePuzzleAttemptArgs
): void {
  const entries = flattenPuzzleRatingArgs(args);
  for (const read of readBatchLookups(tx, args.ownerId, entries)) void read;
}

export function readBatchInputs(
  tx: MutationDb,
  ownerId: string,
  entries: readonly SinglePuzzleRatingArgs[]
) {
  return Promise.all([
    ...readBatchLookups(tx, ownerId, entries),
    tx.query(sql<{ readonly max_order: number | bigint | string | null }>`
      SELECT COALESCE(MAX(activity_order), 0) AS max_order
      FROM chess_puzzle_interactions
      WHERE owner_id = ${ownerId}
    `),
  ]);
}
