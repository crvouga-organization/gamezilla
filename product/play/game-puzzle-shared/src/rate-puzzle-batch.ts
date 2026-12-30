import { assert } from '@platform/assert-shared/singleton';
import sql, { bulk, join } from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import {
  flattenPuzzleRatingArgs,
  type QuotaChargeInsert,
  type RatePuzzleAttemptArgs,
  resolveBatchQuota,
  type SinglePuzzleRatingArgs,
} from './batch-puzzle-rating';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import {
  applyPuzzleAttemptRating,
  type PuzzleRatingState,
  readPuzzleRatingState,
} from './rating';
import { puzzleOutcomeId, puzzleRatingEventId } from './rating-event';
import {
  type RecordedMoveRow,
  type RecordedPlay,
  recordRatedDailyTry,
} from './recorded-play';

export type BatchCatalogueLine = {
  readonly rating: number;
  readonly ratingDeviation: number;
  readonly playerMoves: readonly string[];
  readonly solves: (actions: readonly string[]) => boolean;
  readonly solverActions: (line: string) => readonly string[];
};

export type BatchDeps = {
  readonly wholeNumber: (value: unknown) => number | null;
  readonly catalogueLine: (
    env: MutationEnv,
    puzzleId: string,
    row: { readonly fen: string; readonly moves: string }
  ) => Pick<BatchCatalogueLine, 'playerMoves' | 'solves' | 'solverActions'>;
  readonly solvesLine: (
    args: Pick<SinglePuzzleRatingArgs, 'followedLine'>,
    recorded: readonly string[],
    catalogue: BatchCatalogueLine
  ) => boolean;
  readonly assertAttemptLine: (
    args: Pick<SinglePuzzleRatingArgs, 'outcome' | 'followedLine'>,
    recorded: readonly string[],
    catalogue: BatchCatalogueLine
  ) => void;
  readonly isValidScore: (
    args: Pick<SinglePuzzleRatingArgs, 'outcome' | 'scorePermille'>
  ) => boolean;
};

type BatchCtx = { readonly tx: MutationDb; readonly env: MutationEnv };
type CatalogueRow = {
  readonly id: string;
  readonly fen: unknown;
  readonly rating: unknown;
  readonly rating_deviation: unknown;
  readonly moves: unknown;
};
type MoveWithPuzzleRow = RecordedMoveRow & { readonly puzzle_id: string };
type OutcomeWithIdRow = {
  readonly id: string;
  readonly puzzle_id: string;
  readonly kind: string;
};
type ProfileWithIdRow = {
  readonly id: string;
  readonly rating: number | null;
  readonly rating_deviation: number | null;
  readonly volatility_micros: number | null;
};
type ProfileTracker = {
  readonly id: string;
  readonly ownerId: string;
  readonly exists: boolean;
  readonly initial: PuzzleRatingState;
  current: PuzzleRatingState;
  touched: boolean;
};
type OutcomeInsert = readonly [
  string,
  string,
  string,
  number,
  string,
  number,
  string,
  number,
];
type RatingEventInsert = readonly [
  string,
  string,
  string,
  number,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
];
type DailyEntry = {
  readonly entry: SinglePuzzleRatingArgs;
  readonly play: RecordedPlay;
  readonly catalogue: BatchCatalogueLine;
};

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function readBatchInputs(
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
  return Promise.all([
    tx.query(sql<CatalogueRow>`
      SELECT id, fen, rating, rating_deviation, moves
      FROM chess_puzzles
      WHERE id IN (${join(puzzleIds.map((id) => sql`${id}`))}) AND deleted_at IS NULL
    `),
    tx.query(sql<{ readonly id: string }>`
      SELECT id FROM chess_puzzle_rating_events
      WHERE id IN (${join(eventIds.map((id) => sql`${id}`))})
    `),
    tx.query(sql<MoveWithPuzzleRow>`
      SELECT puzzle_id, kind, uci, "at"
      FROM chess_puzzle_interactions
      WHERE owner_id = ${ownerId}
        AND puzzle_id IN (${join(puzzleIds.map((id) => sql`${id}`))})
        AND deleted_at IS NULL
      ORDER BY activity_order ASC NULLS LAST, id ASC
    `),
    tx.query(sql<OutcomeWithIdRow>`
      SELECT id, puzzle_id, kind FROM chess_puzzle_interactions
      WHERE id IN (${join(outcomeIds.map((id) => sql`${id}`))})
    `),
    tx.query(sql<ProfileWithIdRow>`
      SELECT id, rating, rating_deviation, volatility_micros
      FROM chess_puzzle_profiles
      WHERE id IN (${join(profileIds.map((id) => sql`${id}`))}) AND deleted_at IS NULL
    `),
    tx.query(sql<{ readonly max_order: number | bigint | string | null }>`
      SELECT COALESCE(MAX(activity_order), 0) AS max_order
      FROM chess_puzzle_interactions
      WHERE owner_id = ${ownerId}
    `),
  ]);
}

function extractRecordedPlay(rows: readonly RecordedMoveRow[]): RecordedPlay {
  let playStart = -1;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index]?.kind === PUZZLE_INTERACTION_KIND.started) {
      playStart = index;
    }
  }
  const play = playStart < 0 ? rows : rows.slice(playStart + 1);
  const moves: string[] = [];
  let hints = 0;
  for (const row of play) {
    if (row.kind === PUZZLE_INTERACTION_KIND.usedHint) hints += 1;
    if (row.kind !== PUZZLE_INTERACTION_KIND.moved) continue;
    if (row.uci === null || row.uci.length === 0) continue;
    moves.push(row.uci);
  }
  return { moves, hints, startedAt: rows[playStart]?.at ?? null };
}

function indexCatalogue(
  rows: readonly CatalogueRow[],
  env: MutationEnv,
  deps: BatchDeps
): Map<string, BatchCatalogueLine> {
  const map = new Map<string, BatchCatalogueLine>();
  for (const row of rows) {
    const rating = deps.wholeNumber(row.rating);
    const ratingDeviation = deps.wholeNumber(row.rating_deviation);
    const moves = typeof row.moves === 'string' ? row.moves : null;
    if (rating === null || ratingDeviation === null || moves === null) continue;
    map.set(row.id, {
      rating,
      ratingDeviation,
      ...deps.catalogueLine(env, row.id, {
        fen: typeof row.fen === 'string' ? row.fen : '',
        moves,
      }),
    });
  }
  return map;
}

function indexMovesByPuzzle(
  rows: readonly MoveWithPuzzleRow[]
): Map<string, RecordedPlay> {
  const grouped = new Map<string, RecordedMoveRow[]>();
  for (const row of rows) {
    let list = grouped.get(row.puzzle_id);
    if (list === undefined) {
      list = [];
      grouped.set(row.puzzle_id, list);
    }
    list.push(row);
  }
  const plays = new Map<string, RecordedPlay>();
  for (const [puzzleId, list] of grouped) {
    plays.set(puzzleId, extractRecordedPlay(list));
  }
  return plays;
}

function indexProfiles(
  rows: readonly ProfileWithIdRow[],
  ownerId: string,
  entries: readonly SinglePuzzleRatingArgs[]
): Map<string, ProfileTracker> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const trackers = new Map<string, ProfileTracker>();
  for (const entry of entries) {
    const id = puzzleOwnerKey(puzzleNamespaceOf(entry.puzzleId), ownerId);
    if (trackers.has(id)) continue;
    const row = byId.get(id);
    const state = readPuzzleRatingState({
      rating: row?.rating,
      ratingDeviation: row?.rating_deviation,
      volatilityMicros: row?.volatility_micros,
    });
    trackers.set(id, {
      id,
      ownerId,
      exists: row !== undefined,
      initial: state,
      current: state,
      touched: false,
    });
  }
  return trackers;
}

function assertOutcomeMatches(
  existing: { readonly puzzle_id: string; readonly kind: string } | undefined,
  entry: SinglePuzzleRatingArgs
): boolean {
  if (existing === undefined) return true;
  if (existing.puzzle_id !== entry.puzzleId || existing.kind !== entry.outcome)
    throw new MutationError(
      'CHESS_ATTEMPT_ALREADY_FINISHED',
      'The attempt already has its first result.'
    );
  return false;
}

function writeProfileTracker(
  tx: MutationDb,
  tracker: ProfileTracker,
  at: string
): Promise<void> {
  const conflict = 'Puzzle rating changed while this result was recorded.';
  if (!tracker.exists) {
    return tx
      .run(sql`
        INSERT INTO chess_puzzle_profiles (
          id, owner_id, rating, rating_deviation, volatility_micros,
          last_interaction_at
        ) VALUES (
          ${tracker.id}, ${tracker.ownerId}, ${tracker.current.rating},
          ${tracker.current.ratingDeviation}, ${tracker.current.volatilityMicros},
          ${at}
        ) ON CONFLICT (id) DO NOTHING
      `)
      .then((inserted) => {
        if (inserted.changes !== 1) throw new Error(conflict);
      });
  }
  return tx
    .query(sql<{ readonly id: string }>`
      UPDATE chess_puzzle_profiles
      SET rating = ${tracker.current.rating},
          rating_deviation = ${tracker.current.ratingDeviation},
          volatility_micros = ${tracker.current.volatilityMicros},
          last_interaction_at = ${at}
      WHERE id = ${tracker.id}
        AND deleted_at IS NULL
        AND rating = ${tracker.initial.rating}
        AND rating_deviation = ${tracker.initial.ratingDeviation}
        AND volatility_micros = ${tracker.initial.volatilityMicros}
      RETURNING id
    `)
    .then((written) => {
      if (written.length !== 1) throw new Error(conflict);
    });
}

function assertValidEntries(
  entries: readonly SinglePuzzleRatingArgs[],
  env: MutationEnv,
  deps: BatchDeps
): void {
  for (const entry of entries) {
    if (entry.ownerId !== env.actorId) {
      throw new MutationError(
        'CHESS_WRITE_DENIED',
        'You can only update your own puzzle activity.'
      );
    }
    if (!deps.isValidScore(entry)) {
      throw new MutationError(
        'CHESS_RATING_SCORE_INVALID',
        'A puzzle attempt scores 0, 500 or 1000 permille.'
      );
    }
  }
}

type PlanState = {
  readonly catalogues: Map<string, BatchCatalogueLine>;
  readonly plays: Map<string, RecordedPlay>;
  readonly outcomes: Map<string, { puzzle_id: string; kind: string }>;
  readonly ratedIds: Set<string>;
  readonly trackers: Map<string, ProfileTracker>;
  readonly outcomeInserts: OutcomeInsert[];
  readonly eventInserts: RatingEventInsert[];
  readonly dailyEntries: DailyEntry[];
  nextOrder: number;
};

function recordPlannedOutcome(args: {
  readonly state: PlanState;
  readonly entry: SinglePuzzleRatingArgs;
  readonly recorded: RecordedPlay;
  readonly catalogue: BatchCatalogueLine;
  readonly at: string;
}): void {
  const { state, entry, recorded, catalogue, at } = args;
  const outcomeId = puzzleOutcomeId(entry.ownerId, entry.attemptKey);
  if (!assertOutcomeMatches(state.outcomes.get(outcomeId), entry)) return;
  state.outcomes.set(outcomeId, {
    puzzle_id: entry.puzzleId,
    kind: entry.outcome,
  });
  state.nextOrder += 1;
  state.outcomeInserts.push([
    outcomeId,
    entry.ownerId,
    entry.puzzleId,
    catalogue.rating,
    entry.outcome,
    entry.solveIdx,
    at,
    state.nextOrder,
  ]);
  state.dailyEntries.push({
    entry,
    play: {
      ...recorded,
      startedAt: recorded.startedAt ?? entry.startedAt ?? null,
    },
    catalogue,
  });
}

function recordPlannedRating(args: {
  readonly state: PlanState;
  readonly entry: SinglePuzzleRatingArgs;
  readonly eventId: string;
  readonly catalogue: BatchCatalogueLine;
  readonly at: string;
}): void {
  const { state, entry, eventId, catalogue, at } = args;
  const tracker = state.trackers.get(
    puzzleOwnerKey(puzzleNamespaceOf(entry.puzzleId), entry.ownerId)
  );
  assert.ok(tracker !== undefined, 'every entry has a profile tracker');
  const before = tracker.current;
  const after = applyPuzzleAttemptRating({
    player: before,
    puzzleRating: catalogue.rating,
    puzzleRatingDeviation: catalogue.ratingDeviation,
    scorePermille: entry.scorePermille,
  });
  tracker.current = after;
  tracker.touched = true;
  state.ratedIds.add(eventId);
  state.eventInserts.push([
    eventId,
    entry.ownerId,
    entry.puzzleId,
    catalogue.rating,
    entry.outcome,
    entry.scorePermille,
    before.rating,
    after.rating,
    before.ratingDeviation,
    after.ratingDeviation,
    after.volatilityMicros,
    at,
  ]);
}

function planEntry(
  state: PlanState,
  entry: SinglePuzzleRatingArgs,
  at: string,
  deps: BatchDeps
): void {
  const catalogue = state.catalogues.get(entry.puzzleId);
  if (catalogue === undefined) {
    throw new MutationError(
      'CHESS_PUZZLE_UNKNOWN',
      'That puzzle is not in the catalogue.'
    );
  }
  const recorded = state.plays.get(entry.puzzleId) ?? {
    moves: [],
    hints: 0,
    startedAt: null,
  };
  const eventId = puzzleRatingEventId(entry.ownerId, entry.puzzleId);
  const rated = state.ratedIds.has(eventId);
  if (!rated) deps.assertAttemptLine(entry, recorded.moves, catalogue);
  recordPlannedOutcome({ state, entry, recorded, catalogue, at });
  if (!rated) recordPlannedRating({ state, entry, eventId, catalogue, at });
}

function insertOutcomeRows(
  tx: MutationDb,
  rows: readonly OutcomeInsert[]
): Promise<unknown> {
  return tx.run(sql`
    INSERT INTO chess_puzzle_interactions (
      id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, "at", activity_order
    ) VALUES ${bulk(
      rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]])
    )}
    ON CONFLICT (id) DO NOTHING
  `);
}

function insertRatingEventRows(
  tx: MutationDb,
  rows: readonly RatingEventInsert[]
): Promise<unknown> {
  return tx.run(sql`
    INSERT INTO chess_puzzle_rating_events (
      id, owner_id, puzzle_id, puzzle_rating, outcome, score_permille,
      rating_before, rating_after, rating_deviation_before,
      rating_deviation_after, volatility_micros_after, "at"
    ) VALUES ${bulk(
      rows.map((r) => [
        r[0],
        r[1],
        r[2],
        r[3],
        r[4],
        r[5],
        r[6],
        r[7],
        r[8],
        r[9],
        r[10],
        r[11],
      ])
    )}
    ON CONFLICT (id) DO NOTHING
  `);
}

function insertQuotaRows(
  tx: MutationDb,
  rows: readonly QuotaChargeInsert[]
): Promise<unknown> {
  return tx.run(sql`
    INSERT INTO permissions_quota_ledger (
      id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
    ) VALUES ${bulk(rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], r[6]]))}
    ON CONFLICT (id) DO NOTHING
  `);
}

function bulkInsertWrites(
  tx: MutationDb,
  state: PlanState,
  quotaInserts: readonly QuotaChargeInsert[]
): Promise<unknown>[] {
  const writes: Promise<unknown>[] = [];
  if (state.outcomeInserts.length > 0) {
    writes.push(insertOutcomeRows(tx, state.outcomeInserts));
  }
  if (state.eventInserts.length > 0) {
    writes.push(insertRatingEventRows(tx, state.eventInserts));
  }
  if (quotaInserts.length > 0) {
    writes.push(insertQuotaRows(tx, quotaInserts));
  }
  return writes;
}

export async function runBatchedPuzzleRatings(
  ctx: BatchCtx,
  args: RatePuzzleAttemptArgs,
  deps: BatchDeps
): Promise<void> {
  const entries = flattenPuzzleRatingArgs(args);
  assertValidEntries(entries, ctx.env, deps);
  const ownerId = ctx.env.actorId;
  const [catRows, ratedRows, moveRows, outRows, profRows, maxRows] =
    await readBatchInputs(ctx.tx, ownerId, entries);
  const initialRated = new Set(ratedRows.map((row) => row.id));
  const quotaInserts = await resolveBatchQuota(
    ctx,
    entries,
    initialRated,
    ctx.env.now().getTime()
  );
  const state: PlanState = {
    catalogues: indexCatalogue(catRows, ctx.env, deps),
    plays: indexMovesByPuzzle(moveRows),
    outcomes: new Map(
      outRows.map((row) => [
        row.id,
        { puzzle_id: row.puzzle_id, kind: row.kind },
      ])
    ),
    ratedIds: new Set(initialRated),
    trackers: indexProfiles(profRows, ownerId, entries),
    outcomeInserts: [],
    eventInserts: [],
    dailyEntries: [],
    nextOrder: Number(maxRows[0]?.max_order ?? 0),
  };
  const at = ctx.env.now().toISOString();
  for (const entry of entries) planEntry(state, entry, at, deps);
  const writes = bulkInsertWrites(ctx.tx, state, quotaInserts);
  for (const tracker of state.trackers.values()) {
    if (tracker.touched) writes.push(writeProfileTracker(ctx.tx, tracker, at));
  }
  for (const { entry, play, catalogue } of state.dailyEntries) {
    writes.push(
      recordRatedDailyTry(ctx, entry, play, (moves) =>
        deps.solvesLine(entry, moves, catalogue)
      )
    );
  }
  if (writes.length > 0) await finishWriteWave(ctx.tx, Promise.all(writes));
}
