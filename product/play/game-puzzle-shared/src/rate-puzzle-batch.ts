import { assert } from '@platform/assert-shared/singleton';
import sql, { bulk } from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import type { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import type {
  CatalogueLine,
  CatalogueRow,
  flattenPuzzleRatingArgs,
  MoveWithPuzzleRow,
  ProfileWithIdRow,
  QuotaChargeInsert,
  RatePuzzleAttemptArgs,
  readBatchInputs,
  resolveBatchQuota,
  SinglePuzzleRatingArgs,
} from './batch-puzzle-rating';
import type { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import type { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import type { PuzzleRatingState, readPuzzleRatingState } from './rating';
import type { applyPuzzleAttemptRating } from './rating-change';
import type { puzzleOutcomeId, puzzleRatingEventId } from './rating-event';
import type {
  RecordedMoveRow,
  RecordedPlay,
  recordRatedDailyTry,
} from './recorded-play';
import type { puzzleAttemptedEvent } from './telemetry';

export type BatchDeps = {
  readonly wholeNumber: (value: unknown) => number | null;
  readonly catalogueLine: (
    env: MutationEnv,
    puzzleId: string,
    row: { readonly fen: string; readonly moves: string }
  ) => Pick<CatalogueLine, 'playerMoves' | 'solves' | 'solverActions'>;
  readonly solvesLine: (
    args: Pick<SinglePuzzleRatingArgs, 'followedLine'>,
    recorded: readonly string[],
    catalogue: CatalogueLine
  ) => boolean;
  readonly assertAttemptLine: (
    args: Pick<SinglePuzzleRatingArgs, 'outcome' | 'followedLine'>,
    recorded: readonly string[],
    catalogue: CatalogueLine
  ) => void;
  readonly isValidScore: (
    args: Pick<SinglePuzzleRatingArgs, 'outcome' | 'scorePermille'>
  ) => boolean;
  readonly mutationError: (code: string, message: string) => MutationError;
  readonly finishWriteWave: typeof finishWriteWave;
  readonly interactionKind: typeof PUZZLE_INTERACTION_KIND;
  readonly flattenPuzzleRatingArgs: typeof flattenPuzzleRatingArgs;
  readonly readBatchInputs: typeof readBatchInputs;
  readonly resolveBatchQuota: typeof resolveBatchQuota;
  readonly puzzleNamespaceOf: typeof puzzleNamespaceOf;
  readonly puzzleOwnerKey: typeof puzzleOwnerKey;
  readonly applyPuzzleAttemptRating: typeof applyPuzzleAttemptRating;
  readonly readPuzzleRatingState: typeof readPuzzleRatingState;
  readonly puzzleOutcomeId: typeof puzzleOutcomeId;
  readonly puzzleRatingEventId: typeof puzzleRatingEventId;
  readonly recordRatedDailyTry: typeof recordRatedDailyTry;
  readonly puzzleAttemptedEvent: typeof puzzleAttemptedEvent;
};

type BatchCtx = { readonly tx: MutationDb; readonly env: MutationEnv };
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
  readonly catalogue: CatalogueLine;
};

function extractRecordedPlay(
  rows: readonly RecordedMoveRow[],
  kind: typeof PUZZLE_INTERACTION_KIND
): RecordedPlay {
  let playStart = -1;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index]?.kind === kind.started) {
      playStart = index;
    }
  }
  const play = playStart < 0 ? rows : rows.slice(playStart + 1);
  const moves: string[] = [];
  let hints = 0;
  for (const row of play) {
    if (row.kind === kind.usedHint) hints += 1;
    if (row.kind !== kind.moved) continue;
    if (row.uci === null || row.uci.length === 0) continue;
    moves.push(row.uci);
  }
  return { moves, hints, startedAt: rows[playStart]?.at ?? null };
}

function indexCatalogue(
  rows: readonly CatalogueRow[],
  env: MutationEnv,
  deps: BatchDeps
): Map<string, CatalogueLine> {
  const map = new Map<string, CatalogueLine>();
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
  rows: readonly MoveWithPuzzleRow[],
  kind: typeof PUZZLE_INTERACTION_KIND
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
    plays.set(puzzleId, extractRecordedPlay(list, kind));
  }
  return plays;
}

function indexProfiles(
  rows: readonly ProfileWithIdRow[],
  ownerId: string,
  entries: readonly SinglePuzzleRatingArgs[],
  deps: BatchDeps
): Map<string, ProfileTracker> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const trackers = new Map<string, ProfileTracker>();
  for (const entry of entries) {
    const id = deps.puzzleOwnerKey(
      deps.puzzleNamespaceOf(entry.puzzleId),
      ownerId
    );
    if (trackers.has(id)) continue;
    const row = byId.get(id);
    const state = deps.readPuzzleRatingState({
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
  entry: SinglePuzzleRatingArgs,
  deps: BatchDeps
): boolean {
  if (existing === undefined) return true;
  if (existing.puzzle_id !== entry.puzzleId || existing.kind !== entry.outcome)
    throw deps.mutationError(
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
      RETURNING *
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
      throw deps.mutationError(
        'CHESS_WRITE_DENIED',
        'You can only update your own puzzle activity.'
      );
    }
    if (!deps.isValidScore(entry)) {
      throw deps.mutationError(
        'CHESS_RATING_SCORE_INVALID',
        'A puzzle attempt scores 0, 500 or 1000 permille.'
      );
    }
  }
}

type PlanState = {
  readonly deps: BatchDeps;
  readonly catalogues: Map<string, CatalogueLine>;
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
  readonly catalogue: CatalogueLine;
  readonly at: string;
}): void {
  const { state, entry, recorded, catalogue, at } = args;
  const outcomeId = state.deps.puzzleOutcomeId(entry.ownerId, entry.attemptKey);
  if (!assertOutcomeMatches(state.outcomes.get(outcomeId), entry, state.deps))
    return;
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
  readonly catalogue: CatalogueLine;
  readonly at: string;
}): void {
  const { state, entry, eventId, catalogue, at } = args;
  const tracker = state.trackers.get(
    state.deps.puzzleOwnerKey(
      state.deps.puzzleNamespaceOf(entry.puzzleId),
      entry.ownerId
    )
  );
  assert.ok(tracker !== undefined, 'every entry has a profile tracker');
  const before = tracker.current;
  const after = state.deps.applyPuzzleAttemptRating({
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
  at: string
): void {
  const catalogue = state.catalogues.get(entry.puzzleId);
  if (catalogue === undefined) {
    throw state.deps.mutationError(
      'CHESS_PUZZLE_UNKNOWN',
      'That puzzle is not in the catalogue.'
    );
  }
  const recorded = state.plays.get(entry.puzzleId) ?? {
    moves: [],
    hints: 0,
    startedAt: null,
  };
  const eventId = state.deps.puzzleRatingEventId(entry.ownerId, entry.puzzleId);
  const rated = state.ratedIds.has(eventId);
  if (!rated) state.deps.assertAttemptLine(entry, recorded.moves, catalogue);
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
    ) VALUES ${bulk(rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]]))}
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
  const entries = deps.flattenPuzzleRatingArgs(args);
  assertValidEntries(entries, ctx.env, deps);
  const ownerId = ctx.env.actorId;
  const [catRows, ratedRows, moveRows, outRows, profRows, maxRows] =
    await deps.readBatchInputs(ctx.tx, ownerId, entries);
  const initialRated = new Set(ratedRows.map((row) => row.id));
  const atMs = ctx.env.now().getTime();
  const quotaInserts = await deps.resolveBatchQuota(
    ctx,
    entries,
    initialRated,
    atMs
  );
  const state: PlanState = {
    deps,
    catalogues: indexCatalogue(catRows, ctx.env, deps),
    plays: indexMovesByPuzzle(moveRows, deps.interactionKind),
    outcomes: new Map(
      outRows.map((row) => [
        row.id,
        { puzzle_id: row.puzzle_id, kind: row.kind },
      ])
    ),
    ratedIds: new Set(initialRated),
    trackers: indexProfiles(profRows, ownerId, entries, deps),
    outcomeInserts: [],
    eventInserts: [],
    dailyEntries: [],
    nextOrder: Number(maxRows[0]?.max_order ?? 0),
  };
  const at = new Date(atMs).toISOString();
  for (const [index, entry] of entries.entries()) {
    const playedAfter = entries.length - 1 - index;
    planEntry(state, entry, new Date(atMs - playedAfter).toISOString());
  }
  const writes = bulkInsertWrites(ctx.tx, state, quotaInserts);
  for (const tracker of state.trackers.values()) {
    if (tracker.touched) writes.push(writeProfileTracker(ctx.tx, tracker, at));
  }
  for (const { entry, play, catalogue } of state.dailyEntries) {
    writes.push(
      deps.recordRatedDailyTry(ctx, entry, play, (moves) =>
        deps.solvesLine(entry, moves, catalogue)
      )
    );
  }
  const absorbedStart = entries.findLast(
    (entry) => entry.startedAt !== undefined
  );
  if (absorbedStart !== undefined) {
    writes.push(
      deps.puzzleAttemptedEvent.record(ctx, {
        id: `${absorbedStart.ownerId}:${absorbedStart.puzzleId}:${absorbedStart.solveIdx}:${deps.interactionKind.started}`,
        attributes: {
          'puzzle.id': absorbedStart.puzzleId,
          'subject.id': ctx.env.actorId,
        },
      })
    );
  }
  if (writes.length > 0)
    await deps.finishWriteWave(ctx.tx, Promise.all(writes));
}
