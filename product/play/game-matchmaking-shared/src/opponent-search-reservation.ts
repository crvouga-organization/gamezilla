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

function readReservation(ctx: MutationCtx, requestId: string) {
  return readReceipt(
    ctx.tx,
    reservationKey(ctx.env.actorId, requestId),
    KIND,
    (result): result is Reservation => reservation.safeParse(result).success
  ).catch(reused);
}

function activationEpoch(epoch: number) {
  return epoch === UNCLAIMED ? 1 : epoch;
}

async function serializeActivationAndWithdrawal(ctx: MutationCtx, requestId: string) {
  const key = reservationKey(ctx.env.actorId, requestId);
  const locked = await ctx.tx.run(sql`
    UPDATE matchmaking_requests SET updated_at = matchmaking_requests.updated_at
    WHERE owner_id = ${key.ownerId} AND request_id = ${key.requestId}
      AND kind = ${KIND} AND deleted_at IS NULL`);
  if (locked.changes !== 1) unavailable();
}

type Withdrawal = MultiplayerControlArgs & {
  readonly requestId: string;
  readonly pendingFind: string;
  readonly searchId: string;
};

export async function withdrawReservation(ctx: MutationCtx, args: Withdrawal) {
  const input = { ownerId: ctx.env.actorId, requestId: args.requestId };
  const prior = await readReceipt(
    ctx.tx,
    input,
    'withdraw',
    (result): result is { searchId: string } =>
      typeof result === 'object' && result !== null && 'searchId' in result &&
      typeof result.searchId === 'string'
  ).catch(reused);
  if (prior !== undefined && prior.searchId !== args.searchId) requestInUse();
  if (prior === undefined)
    await serializeActivationAndWithdrawal(ctx, args.pendingFind);
  const control = await checkStopReservation(ctx, args);
  if (control === 'legacy') unavailable();
  if (prior !== undefined) return 'withdrawn';
  return {
    control,
    commit: (iso: string) => writeReceipt(ctx.tx, {
      input,
      kind: 'withdraw',
      result: { searchId: args.searchId },
      iso,
    }),
  };
}

export async function checkStopReservation(
  ctx: MutationCtx,
  args: MultiplayerControlArgs & {
    readonly requestId: string;
    readonly pendingFind?: string | undefined;
  }
): Promise<'legacy' | 'unclaimed' | 'controlled'> {
  const { pendingFind } = args;
  const [saved, stopId] = await Promise.all([
    pendingFind === undefined ? undefined : readReservation(ctx, pendingFind),
    readReservation(ctx, args.requestId),
  ]);
  if (stopId !== undefined) requestInUse();
  if (saved === undefined || pendingFind === undefined) return 'legacy';
  if (saved.authority !== authority(ctx, pendingFind, args)) unavailable();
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
    lock: false,
  });
  return 'controlled';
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

export async function searchReservation(
  ctx: MutationCtx,
  args: SearchTerms,
  now: () => Date
) {
  const ownerId = ctx.env.actorId;
  const { requestId } = args;
  const [saved, begun, epoch] = await Promise.all([
    readReservation(ctx, requestId),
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
  if (args.phase === 'activate')
    await serializeActivationAndWithdrawal(ctx, requestId);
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
