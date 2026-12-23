import {
  isJoinResult,
  isLeaveResult,
  readReceipt,
} from '@platform/matchmaking-sql-shared/owner-repository';
import { isRequestIdReused } from '@platform/matchmaking-sql-shared/request-identity';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';

export async function replayOpponentSearchReceipt(
  ctx: MutationCtx,
  requestId: string,
  kind: 'begin' | 'stop'
): Promise<boolean> {
  if (ctx.env.serverNow === undefined || ctx.env.rooms === undefined)
    return false;
  const input = { ownerId: ctx.env.actorId, requestId };
  const refuseReusedId = async (error: unknown): Promise<never> => {
    const isReused = await isRequestIdReused(ctx.tx, input, kind).catch(
      () => false
    );
    if (!isReused) throw error;
    throw new MutationError(
      'CHESS_REQUEST_REUSED',
      'That request belongs to another multiplayer command.'
    );
  };
  if (kind === 'begin') {
    const receipt = await readReceipt(ctx.tx, input, kind, isJoinResult).catch(
      refuseReusedId
    );
    return receipt?.outcome === 'started';
  }
  const receipt = await readReceipt(ctx.tx, input, kind, isLeaveResult).catch(
    refuseReusedId
  );
  return receipt?.removed === true;
}
