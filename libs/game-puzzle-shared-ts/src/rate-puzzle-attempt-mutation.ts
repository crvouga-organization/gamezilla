import { requireChargedInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import * as z from 'zod';
import { PUZZLE_POOL_RATING_CEILING } from './feed-config';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import { puzzleGamesOf } from './puzzle-sessions';
import { ratedStartKeyPrefix } from './rated-start-key';
import type { PuzzleRatingState } from './rating';
import {
  applyPuzzleAttemptRating,
  isPuzzleScorePermille,
  readPuzzleRatingState,
} from './rating';
import { puzzleRatingEventId } from './rating-event';
import { recordDailyResult } from './record-daily-result';
import { actionsSolvePuzzle, solverActions } from './solved-line';
import { lineActions } from './step';

const ratePuzzleAttemptArgs = z.object({
  attemptKey: z.string().min(1),
  solveIdx: z.number().int().nonnegative(),
  ownerId: z.string().min(1),
  puzzleId: z.string().min(1),
  puzzleRating: z.number().int().nonnegative().max(PUZZLE_POOL_RATING_CEILING),
  puzzleRatingDeviation: z
    .number()
    .int()
    .nonnegative()
    .max(PUZZLE_POOL_RATING_CEILING),
  outcome: z.enum([
    PUZZLE_INTERACTION_KIND.solved,
    PUZZLE_INTERACTION_KIND.failed,
    PUZZLE_INTERACTION_KIND.abandoned,
  ]),
  scorePermille: z.number().int().min(0).max(1000),
  followedLine: z.string().max(4096).optional(),
});

type RatePuzzleAttemptArgs = z.infer<typeof ratePuzzleAttemptArgs>;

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

type CatalogueLine = {
  readonly rating: number;
  readonly ratingDeviation: number;
  readonly playerMoves: readonly string[];
  readonly solves: (actions: readonly string[]) => boolean;
  readonly solverActions: (line: string) => readonly string[];
};

type RecordedMoveRow = {
  readonly kind: string | null;
  readonly uci: string | null;
  readonly at: string | null;
};

type RecordedPlay = {
  readonly moves: readonly string[];
  readonly hints: number;
  readonly startedAt: string | null;
};

export function chessPuzzlePlayerMoves(moves: string): readonly string[] {
  const tokens = lineActions(moves);
  const player: string[] = [];
  for (let index = 1; index < tokens.length; index += 2) {
    const token = tokens[index];
    if (token !== undefined) player.push(token);
  }
  return player;
}

function wholeNumber(value: unknown): number | null {
  if (typeof value === 'bigint') {
    if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(value);
  }
  if (typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : null;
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
      : chessPuzzlePlayerMoves(row.moves);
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

function readRecordedMoveRows(
  tx: MutationDb,
  ownerId: string,
  puzzleId: string
): Promise<RecordedMoveRow[]> {
  return rememberRead(
    tx,
    `rate-puzzle:moves:${ownerId}:${puzzleId}`,
    () =>
      tx.query(sql<RecordedMoveRow>`
        SELECT kind, uci, "at"
        FROM chess_puzzle_interactions
        WHERE owner_id = ${ownerId}
          AND puzzle_id = ${puzzleId}
          AND deleted_at IS NULL
        ORDER BY activity_order ASC NULLS LAST, id ASC
      `),
    isArray<RecordedMoveRow>
  );
}

async function recordedPlay(
  tx: MutationDb,
  ownerId: string,
  puzzleId: string
): Promise<RecordedPlay> {
  const rows = await readRecordedMoveRows(tx, ownerId, puzzleId);
  let playStart = -1;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index]?.kind === PUZZLE_INTERACTION_KIND.started)
      playStart = index;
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

function sameMoves(
  recorded: readonly string[],
  expected: readonly string[]
): boolean {
  if (recorded.length !== expected.length) return false;
  for (let index = 0; index < recorded.length; index += 1) {
    if (recorded[index] !== expected[index]) return false;
  }
  return true;
}

function solvesLine(
  args: Pick<RatePuzzleAttemptArgs, 'followedLine'>,
  recorded: readonly string[],
  catalogue: CatalogueLine
): boolean {
  return (
    catalogue.solves(recorded) ||
    (args.followedLine !== undefined &&
      catalogue.solves(catalogue.solverActions(args.followedLine)))
  );
}

function assertAttemptLine(
  args: Pick<RatePuzzleAttemptArgs, 'outcome' | 'followedLine'>,
  recorded: readonly string[],
  catalogue: CatalogueLine
): void {
  if (args.outcome === PUZZLE_INTERACTION_KIND.abandoned) return;
  const solved = args.outcome === PUZZLE_INTERACTION_KIND.solved;
  const accepted = solved
    ? solvesLine(args, recorded, catalogue)
    : !catalogue.solves(recorded);
  if (!accepted) {
    throw new MutationError(
      'CHESS_PUZZLE_LINE_MISMATCH',
      solved
        ? "The recorded moves are not this puzzle's solution."
        : "A failed attempt cannot be the puzzle's full solution."
    );
  }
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
  const id = `${args.ownerId}|${args.attemptKey}`;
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

function isPuzzleAttemptScoreValid(
  args: Pick<RatePuzzleAttemptArgs, 'outcome' | 'scorePermille'>
): boolean {
  if (!isPuzzleScorePermille(args.scorePermille)) return false;
  if (args.outcome === 'solved') return args.scorePermille !== 0;
  if (args.outcome === 'failed') return args.scorePermille !== 1000;
  return args.scorePermille === 0;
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

async function recordDailyTry(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: RatePuzzleAttemptArgs,
  play: RecordedPlay,
  catalogue: CatalogueLine
): Promise<void> {
  if (args.outcome === PUZZLE_INTERACTION_KIND.abandoned) return;
  const solved = args.outcome === PUZZLE_INTERACTION_KIND.solved;
  if (solved && !solvesLine(args, play.moves, catalogue)) return;
  const namespace = puzzleNamespaceOf(args.puzzleId);
  const game = ctx.env.turnGames?.games.find(
    (entry) => entry.capabilities.puzzles?.namespace === namespace
  );
  if (game === undefined) return;
  await recordDailyResult(ctx, game.capabilities.puzzles?.daily, {
    ownerId: args.ownerId,
    gameId: game.rules.id,
    puzzleId: args.puzzleId,
    solved,
    moves: null,
    durationMs: null,
    hints: play.hints,
    stars: null,
    startedAt: play.startedAt,
  });
}

async function orderAfterWinner(tx: MutationDb, args: RatePuzzleAttemptArgs) {
  const id = args.ownerId + '|' + args.attemptKey;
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
  const eventId = puzzleRatingEventId(args.ownerId, args.puzzleId);
  const profileId = puzzleOwnerKey(
    puzzleNamespaceOf(args.puzzleId),
    args.ownerId
  );
  void readCatalogueRows(tx, args.puzzleId);
  void readRatedEventRows(tx, eventId);
  void readRecordedMoveRows(tx, args.ownerId, args.puzzleId);
  void readOutcomeRows(tx, `${args.ownerId}|${args.attemptKey}`);
  void readProfileRows(tx, profileId);
}

export const ratePuzzleAttemptMutation = defineMutation({
  name: 'ratePuzzleAttempt',
  sealsAtWrite: true,
  args: ratePuzzleAttemptArgs,
  readAhead: readRateAttemptAhead,
  async run({ tx, env }, args) {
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
    const chargedP = requireChargedInMutation(
      { tx, env },
      {
        quota: ACTION.puzzleRatedSolve,
        keyPrefix: ratedStartKeyPrefix(args.puzzleId),
      }
    );
    void chargedP.catch(() => undefined);
    const [catalogue, rated, recorded, outcomeRows, profile] =
      await Promise.all([
        readCatalogue(tx, args.puzzleId, env),
        alreadyRated(tx, eventId),
        recordedPlay(tx, args.ownerId, args.puzzleId),
        readOutcomeRows(tx, `${args.ownerId}|${args.attemptKey}`),
        readProfile(tx, key),
      ]);
    if (!rated) {
      assertAttemptLine(args, recorded.moves, catalogue);
      await chargedP;
    }
    const shouldInsertOutcome = assertOutcomeAvailable(outcomeRows[0], args);
    const at = env.now().toISOString();
    if (rated) {
      if (!shouldInsertOutcome) return;
      await finishWriteWave(
        tx,
        Promise.all([
          insertOutcomeInteraction({ tx, env }, args, catalogue.rating, at),
          recordDailyTry({ tx, env }, args, recorded, catalogue),
        ])
      );
      return;
    }
    const [created] = shouldInsertOutcome
      ? await Promise.all([
          insertOutcomeInteraction({ tx, env }, args, catalogue.rating, at),
          recordDailyTry({ tx, env }, args, recorded, catalogue),
        ])
      : [false];
    const won = await applyNewRating({ tx, env }, args, {
      catalogue,
      profile,
      at,
    });
    if (created && !won) await orderAfterWinner(tx, args);
  },
});
