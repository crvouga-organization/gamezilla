import {
  isJoinResult,
  isLeaveResult,
  RequestIdReused,
  readReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';

function refuseReusedId(error: unknown): never {
  if (!(error instanceof RequestIdReused)) throw error;
  throw new MutationError(
    'CHESS_REQUEST_REUSED',
    'That request belongs to another multiplayer command.'
  );
}

export async function replayOpponentSearchReceipt(
  ctx: MutationCtx,
  requestId: string,
  kind: 'begin' | 'stop'
): Promise<boolean> {
  if (ctx.env.serverNow === undefined) return false;
  const input = { ownerId: ctx.env.actorId, requestId };
  if (kind === 'begin') {
    const receipt = await readReceipt(ctx.tx, input, kind, isJoinResult).catch(
      refuseReusedId
    );
    return receipt?.outcome === 'started';
  }
  const receipt = await readReceipt(ctx.tx, input, kind, isLeaveResult).catch(
    refuseReusedId
  );
  return receipt !== undefined;
}

const CLOCK_TOLERANCE_MS = 5 * 60_000;

export function searchIntentId(atMs: number, nonce: string) {
  return `${Math.trunc(atMs)}:${nonce}`;
}

export function recentSearchIntent(id: string, nowMs: number) {
  const split = id.indexOf(':');
  if (split < 1 || split >= id.length - 1) return false;
  const stamp = id.slice(0, split);
  const atMs = Number(stamp);
  return (
    Number.isSafeInteger(atMs) &&
    String(atMs) === stamp &&
    Math.abs(nowMs - atMs) <= CLOCK_TOLERANCE_MS
  );
}
