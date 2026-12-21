import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import type { PuzzleRatingState } from './rating';
import { applyPuzzleAttemptRating } from './rating';
import { puzzleRatingEventId } from './rating-event';

export type RateAttemptWriteArgs = {
  readonly attemptKey: string;
  readonly solveIdx: number;
  readonly ownerId: string;
  readonly puzzleId: string;
  readonly puzzleRating: number;
  readonly puzzleRatingDeviation: number;
  readonly outcome: string;
  readonly scorePermille: number;
};

type ProfileKey = { readonly id: string; readonly ownerId: string };

type RatingWriteContext = {
  readonly catalogue: {
    readonly rating: number;
    readonly ratingDeviation: number;
  };
  readonly profile: {
    readonly exists: boolean;
    readonly state: PuzzleRatingState;
  };
  readonly at: string;
};

export function insertOutcomeInteractionSql(
  args: RateAttemptWriteArgs,
  puzzleRating: number,
  at: string
) {
  const id = `${args.ownerId}|${args.attemptKey}`;
  return sql`
    INSERT INTO chess_puzzle_interactions (
      id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, "at", activity_order
    ) VALUES (
      ${id}, ${args.ownerId}, ${args.puzzleId}, ${puzzleRating},
      ${args.outcome}, ${args.solveIdx}, ${at},
      (SELECT COALESCE(MAX(activity_order), 0) + 1 FROM chess_puzzle_interactions WHERE owner_id = ${args.ownerId})
    ) ON CONFLICT (id) DO NOTHING
  `;
}

export async function insertOutcomeInteraction(
  tx: MutationDb,
  args: RateAttemptWriteArgs,
  puzzleRating: number,
  at: string
): Promise<boolean> {
  const id = `${args.ownerId}|${args.attemptKey}`;
  const inserted = await tx.run(
    insertOutcomeInteractionSql(args, puzzleRating, at)
  );
  if (inserted.changes === 1) return true;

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

function insertRatingEventSql(
  args: RateAttemptWriteArgs,
  puzzleRating: number,
  change: { before: PuzzleRatingState; after: PuzzleRatingState; at: string }
) {
  return sql`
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
  `;
}

async function insertRatingEvent(
  tx: MutationDb,
  args: RateAttemptWriteArgs,
  puzzleRating: number,
  change: { before: PuzzleRatingState; after: PuzzleRatingState; at: string }
): Promise<boolean> {
  const inserted = await tx.run(
    insertRatingEventSql(args, puzzleRating, change)
  );
  return inserted.changes === 1;
}

function updateProfileSql(
  profile: ProfileKey,
  next: {
    state: PuzzleRatingState;
    before: PuzzleRatingState;
    at: string;
  }
) {
  return sql`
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
}

function insertProfileSql(
  profile: ProfileKey,
  next: {
    state: PuzzleRatingState;
    at: string;
  }
) {
  return sql`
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
  `;
}

async function writeProfile(
  tx: MutationDb,
  profile: ProfileKey,
  next: {
    state: PuzzleRatingState;
    before: PuzzleRatingState;
    at: string;
    exists: boolean;
  }
): Promise<void> {
  if (next.exists) {
    const written = await tx.query(sql<{ readonly id: string }>`
      ${updateProfileSql(profile, next)}
      RETURNING *
    `);
    if (written.length !== 1) {
      throw new Error('Puzzle rating changed while this result was recorded.');
    }
    return;
  }
  const inserted = await tx.run(insertProfileSql(profile, next));
  if (inserted.changes !== 1)
    throw new Error('Puzzle rating changed while this result was recorded.');
}

function nextRatingAfterAttempt(
  state: PuzzleRatingState,
  catalogue: RatingWriteContext['catalogue'],
  args: RateAttemptWriteArgs
): PuzzleRatingState {
  return applyPuzzleAttemptRating({
    player: state,
    puzzleRating: catalogue.rating,
    puzzleRatingDeviation: catalogue.ratingDeviation,
    scorePermille: args.scorePermille,
  });
}

export async function writeLocalRatedAttempt(
  tx: MutationDb,
  args: RateAttemptWriteArgs,
  context: RatingWriteContext & { readonly shouldInsertOutcome: boolean }
): Promise<void> {
  const { catalogue, profile, at, shouldInsertOutcome } = context;
  const key: ProfileKey = {
    id: puzzleOwnerKey(puzzleNamespaceOf(args.puzzleId), args.ownerId),
    ownerId: args.ownerId,
  };
  const after = nextRatingAfterAttempt(profile.state, catalogue, args);
  const writes: Promise<unknown>[] = [];
  if (shouldInsertOutcome) {
    writes.push(
      tx.run(insertOutcomeInteractionSql(args, catalogue.rating, at))
    );
  }
  writes.push(
    tx.run(
      insertRatingEventSql(args, catalogue.rating, {
        before: profile.state,
        after,
        at,
      })
    ),
    tx.run(
      profile.exists
        ? updateProfileSql(key, { state: after, before: profile.state, at })
        : insertProfileSql(key, { state: after, at })
    )
  );
  await finishWriteWave(tx, Promise.all(writes));
}

export async function applyNewRating(
  tx: MutationDb,
  args: RateAttemptWriteArgs,
  context: RatingWriteContext
): Promise<boolean> {
  const { catalogue, profile, at } = context;
  const key: ProfileKey = {
    id: puzzleOwnerKey(puzzleNamespaceOf(args.puzzleId), args.ownerId),
    ownerId: args.ownerId,
  };
  const after = nextRatingAfterAttempt(profile.state, catalogue, args);
  const inserted = await insertRatingEvent(tx, args, catalogue.rating, {
    before: profile.state,
    after,
    at,
  });
  if (!inserted) return false;
  const written = writeProfile(tx, key, {
    state: after,
    before: profile.state,
    at,
    exists: profile.exists,
  });
  await (profile.exists ? written : finishWriteWave(tx, written));
  return true;
}

export async function orderAfterWinner(
  tx: MutationDb,
  args: Pick<RateAttemptWriteArgs, 'ownerId' | 'attemptKey'>
) {
  const id = `${args.ownerId}|${args.attemptKey}`;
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
