import {
  isJoinResult,
  RequestIdReused,
  readReceipt,
  writeReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import type { PlayStakes } from './match-choice';
import {
  type MultiplayerControlArgs,
  readStandaloneDeviceControl,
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

export async function ownsUnclaimedSearch(
  ctx: MutationCtx,
  pendingFind: string,
  args: MultiplayerControlArgs & { readonly requestId: string }
): Promise<boolean> {
  const saved = await readReservation(ctx, pendingFind);
  if (saved?.standaloneEpoch !== UNCLAIMED) return false;
  if (await readStandaloneDeviceControl(ctx.tx, ctx.env.actorId)) return false;
  if (saved.authority !== authority(ctx, pendingFind, args)) unavailable();
  if (await readReservation(ctx, args.requestId)) requestInUse();
  return true;
}

async function standaloneEpoch(ctx: MutationCtx, args: MultiplayerControlArgs) {
  if (args.spaceId !== undefined) return null;
  const row = await readStandaloneDeviceControl(ctx.tx, ctx.env.actorId);
  if (row === undefined) return UNCLAIMED;
  if (row.deleted_at !== null || row.epoch === null || row.epoch <= 0)
    unavailable();
  return row.epoch;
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
  if (
    saved !== undefined &&
    (saved.authority !== proof || saved.terms !== terms)
  )
    unavailable();
  if (begun !== undefined) {
    if (saved !== undefined && begun.outcome === 'started') return 'started';
    unavailable();
  }
  if (
    saved !== undefined &&
    (saved.standaloneEpoch !== epoch || saved.expiresAtMs <= now().getTime())
  )
    unavailable();
  return {
    unclaimed: epoch === UNCLAIMED,
    async prepare() {
      if (saved !== undefined) return;
      const prepared = now();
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
