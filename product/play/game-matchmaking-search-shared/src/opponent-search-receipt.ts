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
    if (ctx.env.rooms === undefined) return false;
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
