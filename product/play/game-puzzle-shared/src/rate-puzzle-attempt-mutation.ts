import sql from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import { requireChargedInMutation } from '@product/permissions-shared/mutation-permission';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import {
  type CatalogueLine,
  flattenPuzzleRatingArgs,
  puzzleRatingRules,
  RATE_PUZZLE_SHARED_LATER,
  type RatePuzzleAttemptArgs,
  ratePuzzleAttemptArgs,
  readBatchInputs,
  readBatchPuzzleRatingsAhead,
  resolveBatchQuota,
  verifySingleQuota,
} from './batch-puzzle-rating';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import { puzzleGamesOf } from './puzzle-sessions';
import { ratedStartKeyPrefix } from './rated-start-key';
import type { PuzzleRatingState } from './rating';
import { readPuzzleRatingState } from './rating';
import { applyPuzzleAttemptRating } from './rating-change';
import { puzzleOutcomeId, puzzleRatingEventId } from './rating-event';
import {
  type RecordedPlay,
  readRecordedMoveRows,
  recordedPlay,
  recordRatedDailyTry,
} from './recorded-play';
import { actionsSolvePuzzle, solverActions } from './solved-line';
import { lineActions } from './step';
import { puzzleAttemptedEvent } from './telemetry';

const {
  wholeNumber,
  sameMoves,
  solvesLine,
  assertAttemptLine,
  isValidScore: isPuzzleAttemptScoreValid,
} = puzzleRatingRules;

type ProfileSqlRow = {
  readonly rating: number | null;
  readonly rating_deviation: number | null;
  readonly volatility_micros: number | null;
};

type ProfileKey = { readonly id: string; readonly ownerId: string };

type CatalogueSqlRow = {
  readonly fen: unknown;
  readonly rating: unknown;
  readonly rating_deviation: unknown;
  readonly moves: unknown;
};

export function puzzleMovesAfterOpponentSetup(
  moves: string
): readonly string[] {
  const tokens = lineActions(moves);
  const player: string[] = [];
  for (let index = 1; index < tokens.length; index += 2) {
    const token = tokens[index];
    if (token !== undefined) player.push(token);
  }
  return player;
}

type OutcomeRow = { readonly puzzle_id: string; readonly kind: string };

function isArray<T>(value: unknown): value is T[] {
  return Array.isArray(value);
}

function readCatalogueRows(
  tx: MutationDb,
  puzzleId: string
): Promise<CatalogueSqlRow[]> {
  return rememberRead(
    tx,
    `rate-puzzle:catalogue:${puzzleId}`,
    () =>
      tx.query(sql<CatalogueSqlRow>`
        SELECT fen, rating, rating_deviation, moves
        FROM chess_puzzles
        WHERE id = ${puzzleId}
          AND deleted_at IS NULL
        LIMIT 1
      `),
    isArray<CatalogueSqlRow>
  );
}

async function readCatalogue(
  tx: MutationDb,
  puzzleId: string,
  env: MutationEnv
): Promise<CatalogueLine> {
  const rows = await readCatalogueRows(tx, puzzleId);
  const row = rows[0];
  const rating = wholeNumber(row?.rating);
  const ratingDeviation = wholeNumber(row?.rating_deviation);
  const moves = typeof row?.moves === 'string' ? row.moves : null;
  if (
    row === undefined ||
    moves === null ||
    rating === null ||
    ratingDeviation === null
  ) {
    throw new MutationError(
      'CHESS_PUZZLE_UNKNOWN',
      'That puzzle is not in the catalogue.'
    );
  }
  return {
    rating,
    ratingDeviation,
    ...catalogueLine(env, puzzleId, {
      fen: typeof row.fen === 'string' ? row.fen : '',
      moves,
    }),
  };
}

function catalogueLine(
  env: MutationEnv,
  puzzleId: string,
  row: { readonly fen: string; readonly moves: string }
): Pick<CatalogueLine, 'playerMoves' | 'solves' | 'solverActions'> {
  const namespace = puzzleNamespaceOf(puzzleId);
  const registered = env.turnGames?.games.find(
    (entry) => entry.capabilities.puzzles?.namespace === namespace
  );
  const playerMoves =
    registered?.capabilities.puzzles?.lineMode === 'solver-only'
      ? lineActions(row.moves)
      : puzzleMovesAfterOpponentSetup(row.moves);
  const found =
    env.turnGames === undefined ? null : puzzleGamesOf(env.turnGames)(row.fen);
  const game = found === 'unoffered' ? null : found;
  return {
    playerMoves,
    solves: (actions) =>
      sameMoves(actions, playerMoves) ||
      (game !== null &&
        actionsSolvePuzzle({
          game,
          position: row.fen,
          line: lineActions(row.moves),
          actions,
        })),
    solverActions: (line) =>
      game === null ? [] : solverActions(game, lineActions(line)),
  };
}

function readProfileRows(
  tx: MutationDb,
  profileId: string
): Promise<ProfileSqlRow[]> {
  return rememberRead(
    tx,
    `rate-puzzle:profile:${profileId}`,
    () =>
      tx.query(sql<ProfileSqlRow>`
        SELECT rating, rating_deviation, volatility_micros
        FROM chess_puzzle_profiles
        WHERE id = ${profileId}
          AND deleted_at IS NULL
        LIMIT 1
      `),
    isArray<ProfileSqlRow>
  );
}

async function readProfile(
  tx: MutationDb,
  profile: ProfileKey
): Promise<{ exists: boolean; state: PuzzleRatingState }> {
  const rows = await readProfileRows(tx, profile.id);
  const row = rows[0];
  return {
    exists: row !== undefined,
    state: readPuzzleRatingState({
      rating: row?.rating,
      ratingDeviation: row?.rating_deviation,
      volatilityMicros: row?.volatility_micros,
    }),
  };
}

function readRatedEventRows(
  tx: MutationDb,
  eventId: string
): Promise<{ readonly id: string }[]> {
  return rememberRead(
    tx,
    `rate-puzzle:rated:${eventId}`,
    () =>
      tx.query(sql<{ readonly id: string }>`
        SELECT id
        FROM chess_puzzle_rating_events
        WHERE id = ${eventId}
        LIMIT 1
      `),
    isArray<{ readonly id: string }>
  );
}

async function alreadyRated(tx: MutationDb, eventId: string): Promise<boolean> {
  return (await readRatedEventRows(tx, eventId)).length > 0;
}

function readOutcomeRows(tx: MutationDb, id: string): Promise<OutcomeRow[]> {
  return rememberRead(
    tx,
    `rate-puzzle:outcome:${id}`,
    () =>
      tx.query(sql<OutcomeRow>`
        SELECT puzzle_id, kind FROM chess_puzzle_interactions WHERE id = ${id}
      `),
    isArray<OutcomeRow>
  );
}

function assertOutcomeAvailable(
  existing: OutcomeRow | undefined,
  args: RatePuzzleAttemptArgs
): boolean {
  if (existing === undefined) return true;
  if (existing.puzzle_id !== args.puzzleId || existing.kind !== args.outcome)
    throw new MutationError(
      'CHESS_ATTEMPT_ALREADY_FINISHED',
      'The attempt already has its first result.'
    );
  return false;
}

function isCoalesced(env: MutationEnv): boolean {
  return env.serverNow === undefined && env.coalescedLocalWrite === true;
}

async function insertOutcomeInteraction(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs,
  puzzleRating: number,
  at: string
): Promise<boolean> {
  const { tx, env } = ctx;
  const id = puzzleOutcomeId(args.ownerId, args.attemptKey);
  const pending = tx.run(sql`
    INSERT INTO chess_puzzle_interactions (
      id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, "at", activity_order
    ) VALUES (
      ${id}, ${args.ownerId}, ${args.puzzleId}, ${puzzleRating},
      ${args.outcome}, ${args.solveIdx}, ${at},
      (SELECT COALESCE(MAX(activity_order), 0) + 1 FROM chess_puzzle_interactions WHERE owner_id = ${args.ownerId})
    ) ON CONFLICT (id) DO NOTHING
  `);
  if (isCoalesced(env)) {
    await pending;
    return true;
  }
  if ((await pending).changes === 1) return true;

  const [first] = await tx.query(sql<{ puzzle_id: string; kind: string }>`
    SELECT puzzle_id, kind FROM chess_puzzle_interactions WHERE id = ${id}
  `);
  if (first?.puzzle_id !== args.puzzleId || first.kind !== args.outcome)
    throw new MutationError(
      'CHESS_ATTEMPT_ALREADY_FINISHED',
      'The attempt already has its first result.'
    );
  return false;
}

async function insertRatingEvent(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs,
  puzzleRating: number,
  change: { before: PuzzleRatingState; after: PuzzleRatingState; at: string }
): Promise<boolean> {
  const pending = ctx.tx.run(sql`
    INSERT INTO chess_puzzle_rating_events (
      id, owner_id, puzzle_id, puzzle_rating, outcome, score_permille,
      rating_before, rating_after, rating_deviation_before,
      rating_deviation_after, volatility_micros_after, "at"
    )
    VALUES (
      ${puzzleRatingEventId(args.ownerId, args.puzzleId)},
      ${args.ownerId}, ${args.puzzleId}, ${puzzleRating},
      ${args.outcome}, ${args.scorePermille},
      ${change.before.rating}, ${change.after.rating},
      ${change.before.ratingDeviation}, ${change.after.ratingDeviation},
      ${change.after.volatilityMicros}, ${change.at}
    )
    ON CONFLICT (id) DO NOTHING
  `);
  if (isCoalesced(ctx.env)) {
    await pending;
    return true;
  }
  return (await pending).changes === 1;
}

async function writeProfile(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  profile: ProfileKey,
  next: {
    state: PuzzleRatingState;
    before: PuzzleRatingState;
    at: string;
    exists: boolean;
  }
): Promise<void> {
  const { tx, env } = ctx;
  const coalesced = isCoalesced(env);
  if (next.exists) {
    const update = sql`
      UPDATE chess_puzzle_profiles
      SET rating = ${next.state.rating},
          rating_deviation = ${next.state.ratingDeviation},
          volatility_micros = ${next.state.volatilityMicros},
          last_interaction_at = ${next.at}
      WHERE id = ${profile.id}
        AND deleted_at IS NULL
        AND rating = ${next.before.rating}
        AND rating_deviation = ${next.before.ratingDeviation}
        AND volatility_micros = ${next.before.volatilityMicros}
    `;
    if (coalesced) {
      await tx.run(update);
      return;
    }
    const written = await tx.query(sql<{ readonly id: string }>`
      ${update}
      RETURNING *
    `);
    if (written.length !== 1)
      throw new Error('Puzzle rating changed while this result was recorded.');
    return;
  }
  const pending = tx.run(sql`
    INSERT INTO chess_puzzle_profiles (
      id, owner_id, rating, rating_deviation, volatility_micros,
      last_interaction_at
    )
    VALUES (
      ${profile.id}, ${profile.ownerId}, ${next.state.rating},
      ${next.state.ratingDeviation}, ${next.state.volatilityMicros},
      ${next.at}
    )
    ON CONFLICT (id) DO NOTHING
  `);
  if (coalesced) {
    await pending;
    return;
  }
  const inserted = await pending;
  if (inserted.changes !== 1)
    throw new Error('Puzzle rating changed while this result was recorded.');
}

async function applyNewRating(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs,
  context: {
    readonly catalogue: CatalogueLine;
    readonly profile: {
      readonly exists: boolean;
      readonly state: PuzzleRatingState;
    };
    readonly at: string;
  }
): Promise<boolean> {
  const { catalogue, profile, at } = context;
  const key: ProfileKey = {
    id: puzzleOwnerKey(puzzleNamespaceOf(args.puzzleId), args.ownerId),
    ownerId: args.ownerId,
  };
  const after = applyPuzzleAttemptRating({
    player: profile.state,
    puzzleRating: catalogue.rating,
    puzzleRatingDeviation: catalogue.ratingDeviation,
    scorePermille: args.scorePermille,
  });
  const inserted = await insertRatingEvent(ctx, args, catalogue.rating, {
    before: profile.state,
    after,
    at,
  });
  if (!inserted) return false;
  const written = writeProfile(ctx, key, {
    state: after,
    before: profile.state,
    at,
    exists: profile.exists,
  });
  await (profile.exists && !isCoalesced(ctx.env)
    ? written
    : finishWriteWave(ctx.tx, written));
  return true;
}

async function recordOutcome(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs,
  first: {
    readonly catalogue: CatalogueLine;
    readonly recorded: RecordedPlay;
    readonly at: string;
  }
): Promise<boolean> {
  const { catalogue, recorded, at } = first;
  const [created] = await Promise.all([
    insertOutcomeInteraction(ctx, args, catalogue.rating, at),
    recordRatedDailyTry(
      ctx,
      args,
      {
        ...recorded,
        startedAt: recorded.startedAt ?? args.startedAt ?? null,
      },
      (moves) => solvesLine(args, moves, catalogue)
    ),
    args.startedAt === undefined
      ? Promise.resolve()
      : puzzleAttemptedEvent.record(ctx, {
          id: `${args.ownerId}:${args.puzzleId}:${args.solveIdx}:${PUZZLE_INTERACTION_KIND.started}`,
          attributes: {
            'puzzle.id': args.puzzleId,
            'subject.id': ctx.env.actorId,
          },
        }),
  ]);
  return created;
}

async function orderAfterWinner(tx: MutationDb, args: RatePuzzleAttemptArgs) {
  const id = puzzleOutcomeId(args.ownerId, args.attemptKey);
  const [updated] = await tx.query(sql<{ id: string }>`
    UPDATE chess_puzzle_interactions
    SET activity_order = (
      SELECT COALESCE(MAX(activity_order), 0) + 1
      FROM chess_puzzle_interactions
      WHERE owner_id = ${args.ownerId}
    )
    WHERE id = ${id} AND owner_id = ${args.ownerId}
    RETURNING *
  `);
  if (updated?.id !== id) throw new Error('Lost concurrent puzzle result.');
}

function readRateAttemptAhead(tx: MutationDb, args: RatePuzzleAttemptArgs) {
  if (args.earlier !== undefined && args.earlier.length > 0) {
    readBatchPuzzleRatingsAhead(tx, args);
    return;
  }
  const eventId = puzzleRatingEventId(args.ownerId, args.puzzleId);
  const profileId = puzzleOwnerKey(
    puzzleNamespaceOf(args.puzzleId),
    args.ownerId
  );
  void readCatalogueRows(tx, args.puzzleId);
  void readRatedEventRows(tx, eventId);
  void readRecordedMoveRows(tx, args.ownerId, args.puzzleId);
  void readOutcomeRows(tx, puzzleOutcomeId(args.ownerId, args.attemptKey));
  void readProfileRows(tx, profileId);
}

const BATCH_DEPS = {
  wholeNumber,
  catalogueLine,
  solvesLine,
  assertAttemptLine,
  isValidScore: isPuzzleAttemptScoreValid,
  mutationError: (code: string, message: string) =>
    new MutationError(code, message),
  finishWriteWave,
  interactionKind: PUZZLE_INTERACTION_KIND,
  flattenPuzzleRatingArgs,
  readBatchInputs,
  resolveBatchQuota,
  puzzleNamespaceOf,
  puzzleOwnerKey,
  applyPuzzleAttemptRating,
  readPuzzleRatingState,
  puzzleOutcomeId,
  puzzleRatingEventId,
  recordRatedDailyTry,
  puzzleAttemptedEvent,
};

type SingleWrite = {
  readonly catalogue: CatalogueLine;
  readonly rated: boolean;
  readonly recorded: RecordedPlay;
  readonly profile: {
    readonly exists: boolean;
    readonly state: PuzzleRatingState;
  };
  readonly shouldInsertOutcome: boolean;
};

async function loadSinglePuzzleRating(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs
) {
  const { tx, env } = ctx;
  if (args.ownerId !== env.actorId) {
    throw new MutationError(
      'CHESS_WRITE_DENIED',
      'You can only update your own puzzle activity.'
    );
  }
  if (!isPuzzleAttemptScoreValid(args)) {
    throw new MutationError(
      'CHESS_RATING_SCORE_INVALID',
      'A puzzle attempt scores 0, 500 or 1000 permille.'
    );
  }
  const eventId = puzzleRatingEventId(args.ownerId, args.puzzleId);
  const key: ProfileKey = {
    id: puzzleOwnerKey(puzzleNamespaceOf(args.puzzleId), args.ownerId),
    ownerId: args.ownerId,
  };
  const chargedP =
    args.chargeQuota === true
      ? Promise.resolve()
      : requireChargedInMutation(ctx, {
          quota: ACTION.puzzleRatedSolve,
          keyPrefix: ratedStartKeyPrefix(args.puzzleId),
        });
  void chargedP.catch(() => undefined);
  const [catalogue, rated, recorded, outcomeRows, profile] = await Promise.all([
    readCatalogue(tx, args.puzzleId, env),
    alreadyRated(tx, eventId),
    recordedPlay(tx, args.ownerId, args.puzzleId),
    readOutcomeRows(tx, puzzleOutcomeId(args.ownerId, args.attemptKey)),
    readProfile(tx, key),
  ]);
  return { catalogue, rated, recorded, outcomeRows, profile, chargedP };
}

async function writeSinglePuzzleRating(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs,
  commit: SingleWrite
): Promise<void> {
  const { catalogue, rated, recorded, profile, shouldInsertOutcome } = commit;
  const at = ctx.env.now().toISOString();
  if (rated) {
    if (!shouldInsertOutcome) return;
    await finishWriteWave(
      ctx.tx,
      recordOutcome(ctx, args, { catalogue, recorded, at })
    );
    return;
  }
  const created = shouldInsertOutcome
    ? await recordOutcome(ctx, args, { catalogue, recorded, at })
    : false;
  const won = await applyNewRating(ctx, args, { catalogue, profile, at });
  if (created && !won) await orderAfterWinner(ctx.tx, args);
}

export async function preloadBatchedPuzzleRatings(): Promise<void> {
  await import('./rate-puzzle-batch');
}

export const ratePuzzleAttemptMutation = defineMutation({
  name: 'ratePuzzleAttempt',
  concerns: 'owner',
  sealsAtWrite: true,
  sharedLater: RATE_PUZZLE_SHARED_LATER,
  args: ratePuzzleAttemptArgs,
  readAhead: readRateAttemptAhead,
  async run(ctx, args) {
    if (args.earlier !== undefined && args.earlier.length > 0) {
      const { runBatchedPuzzleRatings } = await import('./rate-puzzle-batch');
      await runBatchedPuzzleRatings(ctx, args, BATCH_DEPS);
      return;
    }
    const { catalogue, rated, recorded, outcomeRows, profile, chargedP } =
      await loadSinglePuzzleRating(ctx, args);
    if (!rated) {
      assertAttemptLine(args, recorded.moves, catalogue);
      await (args.chargeQuota === true
        ? verifySingleQuota(ctx, args)
        : chargedP);
    }
    const shouldInsertOutcome = assertOutcomeAvailable(outcomeRows[0], args);
    await writeSinglePuzzleRating(ctx, args, {
      catalogue,
      rated,
      recorded,
      profile,
      shouldInsertOutcome,
    });
  },
});
