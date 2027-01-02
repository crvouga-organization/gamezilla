import { assert } from '@platform/assert-shared/singleton';
import sql, { join } from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
  SharedLater,
  SkippableChange,
  WaitingChange,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  prepareConsume,
  writeConsumeCharge,
} from '@product/permissions-shared/consume-quota-mutation';
import {
  evaluateQuotaWithLedger,
  type QuotaLedgerRow,
} from '@product/permissions-shared/evaluate-quota';
import { QUOTA_NOT_CHARGED } from '@product/permissions-shared/mutation-permission';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { STEP_SHARED_WITHIN_MS } from './attempt-types';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { PUZZLE_POOL_RATING_CEILING } from './pool-ratings';
import { puzzleNamespaceOf, puzzleOwnerKey } from './puzzle-namespace';
import { ratedStartKey, ratedStartKeyPrefix } from './rated-start-key';
import { isPuzzleScorePermille } from './rating';
import { puzzleOutcomeId, puzzleRatingEventId } from './rating-event';
import type { RecordedMoveRow } from './recorded-play';

export const MAX_BATCHED_PUZZLE_RATINGS = 20;
const MAX_JOINED_BATCH_CHARS = 16_000;

const singlePuzzleRatingArgs = z.object({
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
  startedAt: z.string().min(1).max(64).optional(),
  chargeQuota: z.boolean().optional(),
});

export type SinglePuzzleRatingArgs = z.infer<typeof singlePuzzleRatingArgs>;

const earlierPuzzleRatingArgs = singlePuzzleRatingArgs.omit({
  ownerId: true,
});

export const ratePuzzleAttemptArgs = singlePuzzleRatingArgs.extend({
  earlier: z
    .array(earlierPuzzleRatingArgs)
    .min(1)
    .max(MAX_BATCHED_PUZZLE_RATINGS - 1)
    .optional(),
});

export type RatePuzzleAttemptArgs = z.infer<typeof ratePuzzleAttemptArgs>;

export type QuotaChargeInsert = readonly [
  string,
  string,
  string,
  string,
  number,
  string,
  string,
];

type QuotaCtx = { readonly tx: MutationDb; readonly env: MutationEnv };

function stripEarlier(args: RatePuzzleAttemptArgs): SinglePuzzleRatingArgs {
  const { earlier: _earlier, ...single } = args;
  return single;
}

export function flattenPuzzleRatingArgs(
  args: RatePuzzleAttemptArgs
): readonly SinglePuzzleRatingArgs[] {
  const latest = stripEarlier(args);
  return args.earlier === undefined
    ? [latest]
    : [
        ...args.earlier.map((item) => ({ ...item, ownerId: args.ownerId })),
        latest,
      ];
}

export function joinPuzzleRatings(
  waiting: RatePuzzleAttemptArgs,
  next: RatePuzzleAttemptArgs,
  elapsedMs: number
): RatePuzzleAttemptArgs | null {
  assert.ok(Number.isInteger(elapsedMs), 'a pause is whole milliseconds');
  if (
    next.earlier !== undefined ||
    waiting.ownerId !== next.ownerId ||
    puzzleNamespaceOf(waiting.puzzleId) !== puzzleNamespaceOf(next.puzzleId)
  ) {
    return null;
  }
  const earlier = flattenPuzzleRatingArgs(waiting).map(
    ({ ownerId: _ownerId, ...rest }) => rest
  );
  if (
    earlier.length >= MAX_BATCHED_PUZZLE_RATINGS ||
    earlier.some((entry) => entry.puzzleId === next.puzzleId)
  ) {
    return null;
  }
  const joined: RatePuzzleAttemptArgs = { ...next, earlier };
  return JSON.stringify(joined).length <= MAX_JOINED_BATCH_CHARS
    ? joined
    : null;
}

const skippableQuotaSchema = z.object({
  quota: z.literal(ACTION.puzzleRatedSolve),
});

const skippableInteractionSchema = z.object({
  ownerId: z.string().min(1),
  puzzleId: z.string().min(1),
});

const absorbableStartSchema = z.object({
  ownerId: z.string().min(1),
  puzzleId: z.string().min(1),
  kind: z.literal(PUZZLE_INTERACTION_KIND.started),
});

function absorbPuzzleStart(
  earlier: WaitingChange,
  next: RatePuzzleAttemptArgs
): RatePuzzleAttemptArgs | null {
  if (
    earlier.name !== 'appendPuzzleInteraction' ||
    next.startedAt !== undefined
  ) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(earlier.args);
  } catch {
    return null;
  }
  const parsed = absorbableStartSchema.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.ownerId !== next.ownerId ||
    parsed.data.puzzleId !== next.puzzleId
  ) {
    return null;
  }
  return { ...next, startedAt: earlier.createdAt };
}

function canSkipForPuzzleRating(
  earlier: SkippableChange,
  waiting: RatePuzzleAttemptArgs
): boolean {
  let raw: unknown;
  try {
    raw = JSON.parse(earlier.args);
  } catch {
    return false;
  }
  if (earlier.name === 'consumeQuota') {
    return skippableQuotaSchema.safeParse(raw).success;
  }
  if (earlier.name !== 'appendPuzzleInteraction') return false;
  const parsed = skippableInteractionSchema.safeParse(raw);
  if (!parsed.success || parsed.data.ownerId !== waiting.ownerId) return false;
  return flattenPuzzleRatingArgs(waiting).every(
    (entry) => entry.puzzleId !== parsed.data.puzzleId
  );
}

export const RATE_PUZZLE_SHARED_LATER: SharedLater<RatePuzzleAttemptArgs> = {
  waitsMs: () => STEP_SHARED_WITHIN_MS,
  absorbs: absorbPuzzleStart,
  takesIn: {
    join: joinPuzzleRatings,
    forget: async () => ({}),
    maySkip: canSkipForPuzzleRating,
  },
};

function hasPrefixCharge(
  ledger: readonly QuotaLedgerRow[],
  keyPrefix: string
): boolean {
  return ledger.some(
    (row) =>
      typeof row.idempotency_key === 'string' &&
      row.idempotency_key.startsWith(keyPrefix)
  );
}

function buildQuotaInserts(
  ctx: QuotaCtx,
  needCharge: readonly SinglePuzzleRatingArgs[],
  atMs: number,
  policyVersion: string
): QuotaChargeInsert[] {
  const iso = new Date(atMs).toISOString();
  const seenKeys = new Set<string>();
  const rows: QuotaChargeInsert[] = [];
  for (const entry of needCharge) {
    const key = ratedStartKey(entry.puzzleId, atMs);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    rows.push([
      key,
      ctx.env.actorId,
      ACTION.puzzleRatedSolve,
      key,
      1,
      iso,
      policyVersion,
    ]);
  }
  return rows;
}

function assertQuotaReady(
  unrated: readonly SinglePuzzleRatingArgs[],
  needChargeCount: number,
  evaluation: Awaited<ReturnType<typeof evaluateQuotaWithLedger>>
): void {
  const { decision, ledger } = evaluation;
  const missingExisting = unrated.some(
    (entry) =>
      entry.chargeQuota !== true &&
      !hasPrefixCharge(ledger, ratedStartKeyPrefix(entry.puzzleId))
  );
  if (missingExisting) {
    throw new MutationError(
      decision.allowed ? QUOTA_NOT_CHARGED : (decision.reason ?? 'not_granted'),
      `Quota ${ACTION.puzzleRatedSolve} was not charged for this result.`
    );
  }
  if (needChargeCount > 0 && !decision.allowed) {
    throw new MutationError(
      decision.reason ?? 'not_granted',
      `Quota ${ACTION.puzzleRatedSolve} denied.`,
      { decision }
    );
  }
}

export async function resolveBatchQuota(
  ctx: QuotaCtx,
  entries: readonly SinglePuzzleRatingArgs[],
  ratedIds: ReadonlySet<string>,
  atMs: number
): Promise<QuotaChargeInsert[]> {
  const unrated = entries.filter(
    (entry) => !ratedIds.has(puzzleRatingEventId(entry.ownerId, entry.puzzleId))
  );
  if (unrated.length === 0) return [];
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  const needCharge = unrated.filter((entry) => entry.chargeQuota === true);
  const evalBase = {
    identity: ctx.env,
    quota: ACTION.puzzleRatedSolve,
    nowMs,
    clientAtMs: Math.min(ctx.env.now().getTime(), nowMs),
  };
  const evaluation = await evaluateQuotaWithLedger(ctx.tx, {
    ...evalBase,
    amount: Math.max(1, needCharge.length),
  });
  if (evaluation.decision.allowed && evaluation.decision.limit === undefined) {
    return [];
  }
  const toInsert = needCharge.filter(
    (entry) =>
      !hasPrefixCharge(evaluation.ledger, ratedStartKeyPrefix(entry.puzzleId))
  );
  const finalEvaluation =
    toInsert.length !== needCharge.length && toInsert.length > 0
      ? await evaluateQuotaWithLedger(ctx.tx, {
          ...evalBase,
          amount: toInsert.length,
        })
      : evaluation;
  assertQuotaReady(unrated, toInsert.length, finalEvaluation);
  if (toInsert.length === 0) return [];
  return buildQuotaInserts(
    ctx,
    toInsert,
    atMs,
    finalEvaluation.decision.policyVersion
  );
}

export async function verifySingleQuota(
  ctx: QuotaCtx,
  args: RatePuzzleAttemptArgs
): Promise<void> {
  const atMs = ctx.env.now().getTime();
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  const clientAtMs = Math.min(atMs, nowMs);
  const evaluation = await evaluateQuotaWithLedger(ctx.tx, {
    identity: ctx.env,
    quota: ACTION.puzzleRatedSolve,
    nowMs,
    clientAtMs,
    amount: 1,
  });
  if (evaluation.decision.allowed && evaluation.decision.limit === undefined) {
    return;
  }
  if (hasPrefixCharge(evaluation.ledger, ratedStartKeyPrefix(args.puzzleId))) {
    return;
  }
  if (!evaluation.decision.allowed) {
    throw new MutationError(
      evaluation.decision.reason ?? 'not_granted',
      `Quota ${ACTION.puzzleRatedSolve} denied.`,
      { decision: evaluation.decision }
    );
  }
  const key = ratedStartKey(args.puzzleId, atMs);
  const prepared = await prepareConsume(
    ctx.tx,
    ctx.env,
    { id: key, quota: ACTION.puzzleRatedSolve, idempotencyKey: key, amount: 1 },
    { nowMs, clientAtMs }
  );
  if (prepared !== null) await writeConsumeCharge(ctx.tx, prepared);
}

export type CatalogueLine = {
  readonly rating: number;
  readonly ratingDeviation: number;
  readonly playerMoves: readonly string[];
  readonly solves: (actions: readonly string[]) => boolean;
  readonly solverActions: (line: string) => readonly string[];
};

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
  args: Pick<SinglePuzzleRatingArgs, 'followedLine'>,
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
  args: Pick<SinglePuzzleRatingArgs, 'outcome' | 'followedLine'>,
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

function isPuzzleAttemptScoreValid(
  args: Pick<SinglePuzzleRatingArgs, 'outcome' | 'scorePermille'>
): boolean {
  if (!isPuzzleScorePermille(args.scorePermille)) return false;
  if (args.outcome === 'solved') return args.scorePermille !== 0;
  if (args.outcome === 'failed') return args.scorePermille !== 1000;
  return args.scorePermille === 0;
}

export const puzzleRatingRules = {
  wholeNumber,
  sameMoves,
  solvesLine,
  assertAttemptLine,
  isValidScore: isPuzzleAttemptScoreValid,
} as const;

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
