import {
  invalidateReceipt,
  isJoinResult,
  RequestIdReused,
  readReceipt,
  tryWriteReceipt,
  writeReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import sql from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import {
  type MutationCtx,
  type MutationDb,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import { recentSearchIntent } from '@product/game-matchmaking-search-shared/opponent-search-receipt';
import * as z from 'zod';
import type { PlayStakes } from './match-choice';
import {
  type MultiplayerControlArgs,
  preparedSearchDevice,
  readStandaloneDeviceControl,
  requireOwnedMultiplayerDeviceControl,
  verifyStandaloneDeviceControl,
} from './multiplayer-device-control';
import {
  readCompetingController,
  readPreparedSearchControl,
} from './prepared-search-control';

const RESERVATION_MS = 15_000;
const KIND = 'prepare';
const UNCLAIMED = 0;
const reservation = z.object({
  authority: z.string(),
  terms: z.string(),
  expiresAtMs: z.number().int(),
  standaloneEpoch: z.number().int().nonnegative().nullable(),
  transferFrom: z.string().optional(),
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

function activationEpoch(epoch: number, transferFrom: string | undefined) {
  return epoch === UNCLAIMED || transferFrom !== undefined ? epoch + 1 : epoch;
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
      ? sql`result = ${before} AND NOT EXISTS (
          SELECT 1 FROM matchmaking_requests AS prior
          WHERE prior.owner_id = ${key.ownerId} AND prior.request_id = ${requestId}
            AND prior.deleted_at IS NULL)`
      : sql`result IN (${before}, ${consumed})`;
  const locked = await ctx.tx.run(sql`
    UPDATE matchmaking_requests SET result = ${consumed}, updated_at = matchmaking_requests.updated_at
    WHERE owner_id = ${key.ownerId} AND request_id = ${key.requestId}
      AND kind = ${KIND} AND deleted_at IS NULL AND ${matches}`);
  invalidateReceipt(ctx.tx, key);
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

async function requireWithdrawalControl(
  ctx: MutationCtx,
  args: Withdrawal,
  reservation?: Reservation
) {
  if (args.spaceId !== undefined && ctx.env.rooms === undefined) unavailable();
  const saved = reservation ?? (await stopReservation(ctx, args));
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
  const { control, confirm } = await requireWithdrawalControl(ctx, args, saved);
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
  if (
    saved.transferFrom !== undefined &&
    (
      await readCompetingController(
        ctx.tx,
        ctx.env.actorId,
        saved.standaloneEpoch
      )
    )?.proof === saved.transferFrom
  )
    return 'unclaimed';
  await verifyStandaloneDeviceControl(ctx, args.spaceControl, {
    epoch: activationEpoch(saved.standaloneEpoch, saved.transferFrom),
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

async function standaloneEpoch(ctx: MutationCtx, args: SearchTerms) {
  if (args.spaceId !== undefined) return null;
  const control = await readPreparedSearchControl(
    ctx.tx,
    ctx.env.actorId,
    args
  );
  const { row } = control;
  if (row === undefined) return { epoch: UNCLAIMED, control };
  if (row.deleted_at !== null || row.epoch === null || row.epoch <= 0)
    unavailable();
  return { epoch: row.epoch, control };
}

function requireMatchingReservation(
  saved: Reservation | undefined,
  proof: string,
  terms: string
) {
  if (saved === undefined) return;
  if (saved.authority !== proof || saved.terms !== terms) unavailable();
}

async function activateReservation(
  ctx: MutationCtx,
  requestId: string,
  expected: Reservation | undefined
) {
  if (expected === undefined) unavailable();
  if (
    await serializeActivationAndWithdrawal(ctx, requestId, expected, 'activate')
  )
    return 'claimed';
  const { tx, env } = uncached(ctx);
  const ownerId = env.actorId;
  const [saved, begun] = await Promise.all([
    readReservation(tx, ownerId, requestId),
    readReceipt(tx, { ownerId, requestId }, 'begin', isJoinResult).catch(
      reused
    ),
  ]);
  requireMatchingReservation(saved, expected.authority, expected.terms);
  if (saved?.consumed !== true || begun?.outcome !== 'started') unavailable();
  return 'started' as const;
}

function requireOpenReservation(
  saved: Reservation,
  epoch: number | null,
  transferFrom: string | undefined,
  now: () => Date
) {
  if (
    saved.consumed === true ||
    saved.standaloneEpoch !== epoch ||
    saved.transferFrom !== transferFrom ||
    saved.expiresAtMs <= now().getTime()
  )
    unavailable();
}

async function prepareReservation(
  ctx: MutationCtx,
  requestId: string,
  intent: Omit<Reservation, 'expiresAtMs' | 'consumed'>,
  now: () => Date
) {
  const prepared = now();
  if (!recentSearchIntent(requestId, prepared.getTime())) unavailable();
  const ownerId = ctx.env.actorId;
  const inserted = await finishWriteWave(
    ctx.tx,
    tryWriteReceipt(ctx.tx, {
      input: reservationKey(ownerId, requestId),
      kind: KIND,
      result: {
        ...intent,
        expiresAtMs: prepared.getTime() + RESERVATION_MS,
      } satisfies Reservation,
      iso: prepared.toISOString(),
    })
  );
  if (inserted) return;
  const winner = await readReservation(ctx.tx, ownerId, requestId);
  if (winner === undefined) unavailable();
  requireMatchingReservation(winner, intent.authority, intent.terms);
  requireOpenReservation(
    winner,
    intent.standaloneEpoch,
    intent.transferFrom,
    now
  );
}

export async function searchReservation(
  ctx: MutationCtx,
  args: SearchTerms,
  now: () => Date
) {
  const ownerId = ctx.env.actorId;
  const { requestId } = args;
  const [saved, begun, standalone] = await Promise.all([
    readReservation(ctx.tx, ownerId, requestId),
    readReceipt(ctx.tx, { ownerId, requestId }, 'begin', isJoinResult).catch(
      reused
    ),
    standaloneEpoch(ctx, args),
  ]);
  const epoch = standalone?.epoch ?? null;
  const transferFrom = standalone?.control.transfer?.proof;
  const proof = authority(ctx, requestId, args);
  const terms = sha256Hex(
    JSON.stringify([args.gameId, args.timeControl, args.stakes])
  );
  requireMatchingReservation(saved, proof, terms);
  if (begun !== undefined) {
    if (saved !== undefined && begun.outcome === 'started') return 'started';
    unavailable();
  }
  if (saved !== undefined)
    requireOpenReservation(saved, epoch, transferFrom, now);
  if (
    args.phase === 'activate' &&
    (await activateReservation(ctx, requestId, saved)) === 'started'
  )
    return 'started';
  return {
    requireDevice() {
      if (standalone === null) return undefined;
      return preparedSearchDevice(
        ctx,
        args.spaceControl,
        activationEpoch(standalone.epoch, transferFrom),
        standalone.control
      );
    },
    async prepare() {
      if (saved !== undefined) return;
      await prepareReservation(
        ctx,
        requestId,
        { authority: proof, terms, standaloneEpoch: epoch, transferFrom },
        now
      );
    },
    requireLive() {
      if (saved === undefined || saved.expiresAtMs <= now().getTime())
        unavailable();
    },
  };
}
