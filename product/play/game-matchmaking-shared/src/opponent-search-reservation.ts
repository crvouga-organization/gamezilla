import {
  isJoinResult,
  RequestIdReused,
  readReceipt,
  writeReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import sql from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import {
  type MutationCtx,
  type MutationDb,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { recentSearchIntent } from '@product/game-matchmaking-search-shared/search-config';
import * as z from 'zod';
import type { PlayStakes } from './match-choice';
import {
  type MultiplayerControlArgs,
  readStandaloneDeviceControl,
  requireOwnedMultiplayerDeviceControl,
  verifyStandaloneDeviceControl,
} from './multiplayer-device-control';

const RESERVATION_MS = 15_000;
const KIND = 'prepare';
const UNCLAIMED = 0;
const reservation = z.object({
  authority: z.string(),
  terms: z.string(),
  expiresAtMs: z.number().int(),
  standaloneEpoch: z.number().int().nonnegative().nullable(),
  consumed: z.literal(true).optional(),
});

type Reservation = z.infer<typeof reservation>;
type SearchTerms = MultiplayerControlArgs & {
  readonly requestId: string;
  readonly phase: 'prepare' | 'activate';
  readonly gameId?: string | undefined;
  readonly timeControl: string;
  readonly stakes?: PlayStakes | undefined;
};

function reservationKey(ownerId: string, requestId: string) {
  return { ownerId, requestId: `prepare:${sha256Hex(requestId)}` };
}

function authority(
  { env }: MutationCtx,
  requestId: string,
  args: MultiplayerControlArgs
): string {
  return sha256Hex(
    JSON.stringify([
      env.actorId,
      env.accountId,
      env.deviceId,
      requestId,
      args.spaceId,
      args.spaceControl?.clientId,
      args.spaceControl?.token,
    ])
  );
}

function unavailable(): never {
  throw new MutationError(
    'CHESS_UNAVAILABLE',
    'Multiplayer game is unavailable.'
  );
}

function requestInUse(): never {
  throw new MutationError(
    'CHESS_REQUEST_REUSED',
    'That request belongs to another multiplayer command.'
  );
}

function reused(error: unknown): never {
  if (!(error instanceof RequestIdReused)) throw error;
  requestInUse();
}

export function readReservation(
  tx: MutationDb,
  ownerId: string,
  requestId: string
) {
  return readReceipt(
    tx,
    reservationKey(ownerId, requestId),
    KIND,
    (result): result is Reservation => reservation.safeParse(result).success
  ).catch(reused);
}

function activationEpoch(epoch: number) {
  return epoch === UNCLAIMED ? 1 : epoch;
}

function uncached(ctx: MutationCtx): MutationCtx {
  return {
    env: ctx.env,
    tx: {
      ...('dbScope' in ctx.tx ? { dbScope: ctx.tx.dbScope } : {}),
      query: (statement) => ctx.tx.query(statement),
      run: (statement) => ctx.tx.run(statement),
    },
  };
}

// readAhead can see no begin receipt before a competing writer commits.
// Compare the exact reservation under the write lock so only one activation
// can consume it. A withdrawal also locks an already consumed reservation.
async function serializeActivationAndWithdrawal(
  ctx: MutationCtx,
  requestId: string,
  saved: Reservation,
  operation: 'activate' | 'withdraw'
) {
  const key = reservationKey(ctx.env.actorId, requestId);
  const before = JSON.stringify(saved);
  const consumed = JSON.stringify({ ...saved, consumed: true });
  const matches =
    operation === 'activate'
      ? sql`result = ${before}`
      : sql`result IN (${before}, ${consumed})`;
  const locked = await ctx.tx.run(sql`
    UPDATE matchmaking_requests SET result = ${consumed}, updated_at = matchmaking_requests.updated_at
    WHERE owner_id = ${key.ownerId} AND request_id = ${key.requestId}
      AND kind = ${KIND} AND deleted_at IS NULL AND ${matches}`);
  return locked.changes === 1;
}

type StopRequest = MultiplayerControlArgs & {
  readonly requestId: string;
  readonly pendingFind?: string | undefined;
};

type Withdrawal = StopRequest & {
  readonly pendingFind: string;
  readonly searchId: string;
};

async function requireWithdrawalControl(ctx: MutationCtx, args: Withdrawal) {
  if (args.spaceId !== undefined && ctx.env.rooms === undefined) unavailable();
  const saved = await stopReservation(ctx, args);
  if (saved === undefined) unavailable();
  const control = await reservationControl(ctx, args, saved, false);
  return {
    control,
    async confirm() {
      if (
        (await reservationControl(uncached(ctx), args, saved, true)) !== control
      )
        unavailable();
    },
  };
}

export async function replayWithdrawal(ctx: MutationCtx, args: Withdrawal) {
  const prior = await readReceipt(
    ctx.tx,
    { ownerId: ctx.env.actorId, requestId: args.requestId },
    'withdraw',
    (result): result is { searchId: string } =>
      typeof result === 'object' &&
      result !== null &&
      'searchId' in result &&
      typeof result.searchId === 'string'
  ).catch(reused);
  if (prior === undefined) return false;
  if (prior.searchId !== args.searchId) requestInUse();
  await requireWithdrawalControl(ctx, args);
  return true;
}

export async function withdrawReservation(ctx: MutationCtx, args: Withdrawal) {
  if (await replayWithdrawal(ctx, args)) return 'withdrawn';
  const saved = await stopReservation(ctx, args);
  if (
    saved === undefined ||
    !(await serializeActivationAndWithdrawal(
      ctx,
      args.pendingFind,
      saved,
      'withdraw'
    ))
  )
    unavailable();
  if (await replayWithdrawal(uncached(ctx), args)) return 'withdrawn';
  const { control, confirm } = await requireWithdrawalControl(ctx, args);
  return {
    control,
    async commit(iso: string) {
      await writeReceipt(ctx.tx, {
        input: { ownerId: ctx.env.actorId, requestId: args.requestId },
        kind: 'withdraw',
        result: { searchId: args.searchId },
        iso,
      });
      await confirm();
    },
  };
}

async function stopReservation(ctx: MutationCtx, args: StopRequest) {
  const { pendingFind } = args;
  const [saved, stopId] = await Promise.all([
    pendingFind === undefined
      ? undefined
      : readReservation(ctx.tx, ctx.env.actorId, pendingFind),
    readReservation(ctx.tx, ctx.env.actorId, args.requestId),
  ]);
  if (stopId !== undefined) requestInUse();
  if (saved === undefined || pendingFind === undefined) return undefined;
  if (saved.authority !== authority(ctx, pendingFind, args)) unavailable();
  return saved;
}

async function reservationControl(
  ctx: MutationCtx,
  args: StopRequest,
  saved: Reservation,
  lock: boolean
): Promise<'unclaimed' | 'controlled'> {
  if (saved.standaloneEpoch === null) {
    await requireOwnedMultiplayerDeviceControl(ctx, args);
    return 'controlled';
  }
  if (
    saved.standaloneEpoch === UNCLAIMED &&
    (await readStandaloneDeviceControl(ctx.tx, ctx.env.actorId)) === undefined
  )
    return 'unclaimed';
  await verifyStandaloneDeviceControl(ctx, args.spaceControl, {
    epoch: activationEpoch(saved.standaloneEpoch),
    lock,
  });
  return 'controlled';
}

export async function checkStopReservation(
  ctx: MutationCtx,
  args: StopRequest
): Promise<'legacy' | 'unclaimed' | 'controlled'> {
  const saved = await stopReservation(ctx, args);
  if (saved === undefined) return 'legacy';
  return reservationControl(ctx, args, saved, false);
}

async function standaloneEpoch(ctx: MutationCtx, args: MultiplayerControlArgs) {
  if (args.spaceId !== undefined) return null;
  const row = await readStandaloneDeviceControl(ctx.tx, ctx.env.actorId);
  if (row === undefined) return UNCLAIMED;
  if (row.deleted_at !== null || row.epoch === null || row.epoch <= 0)
    unavailable();
  return row.epoch;
}

function requireMatchingReservation(
  saved: Reservation | undefined,
  proof: string,
  terms: string
) {
  if (saved === undefined) return;
  if (saved.authority !== proof || saved.terms !== terms) unavailable();
}

async function concurrentActivation(
  ctx: MutationCtx,
  requestId: string,
  proof: string,
  terms: string
) {
  const { tx, env } = uncached(ctx);
  const ownerId = env.actorId;
  const [saved, begun] = await Promise.all([
    readReservation(tx, ownerId, requestId),
    readReceipt(tx, { ownerId, requestId }, 'begin', isJoinResult).catch(
      reused
    ),
  ]);
  requireMatchingReservation(saved, proof, terms);
  if (saved?.consumed !== true || begun?.outcome !== 'started') unavailable();
  return 'started' as const;
}

export async function searchReservation(
  ctx: MutationCtx,
  args: SearchTerms,
  now: () => Date
) {
  const ownerId = ctx.env.actorId;
  const { requestId } = args;
  const [saved, begun, epoch] = await Promise.all([
    readReservation(ctx.tx, ownerId, requestId),
    readReceipt(ctx.tx, { ownerId, requestId }, 'begin', isJoinResult).catch(
      reused
    ),
    standaloneEpoch(ctx, args),
  ]);
  const proof = authority(ctx, requestId, args);
  const terms = sha256Hex(
    JSON.stringify([args.gameId, args.timeControl, args.stakes])
  );
  requireMatchingReservation(saved, proof, terms);
  if (begun !== undefined) {
    if (saved !== undefined && begun.outcome === 'started') return 'started';
    unavailable();
  }
  if (
    saved !== undefined &&
    (saved.standaloneEpoch !== epoch || saved.expiresAtMs <= now().getTime())
  )
    unavailable();
  if (saved?.consumed === true) unavailable();
  if (args.phase === 'activate') {
    if (saved === undefined) unavailable();
    if (
      !(await serializeActivationAndWithdrawal(
        ctx,
        requestId,
        saved,
        'activate'
      ))
    )
      return concurrentActivation(ctx, requestId, proof, terms);
  }
  return {
    unclaimed: epoch === UNCLAIMED,
    activationEpoch: epoch === null ? null : activationEpoch(epoch),
    async prepare() {
      if (saved !== undefined) return;
      const prepared = now();
      if (!recentSearchIntent(requestId, prepared.getTime())) unavailable();
      await writeReceipt(ctx.tx, {
        input: reservationKey(ownerId, requestId),
        kind: KIND,
        result: {
          authority: proof,
          terms,
          standaloneEpoch: epoch,
          expiresAtMs: prepared.getTime() + RESERVATION_MS,
        } satisfies Reservation,
        iso: prepared.toISOString(),
      });
    },
    requireLive() {
      if (saved === undefined || saved.expiresAtMs <= now().getTime())
        unavailable();
    },
  };
}
