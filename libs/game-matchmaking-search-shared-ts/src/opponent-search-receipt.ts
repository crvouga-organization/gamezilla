import {
  isJoinResult,
  isLeaveResult,
  readReceipt,
} from '@pkgs/matchmaking-sql-shared-ts/owner-repository';
import { RequestIdReusedError } from '@pkgs/matchmaking-sql-shared-ts/request-identity';
import {
  type MutationCtx,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';

function refuseReusedId(error: unknown): never {
  if (!(error instanceof RequestIdReusedError)) throw error;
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
  if (ctx.env.serverNow === undefined || ctx.env.rooms === undefined)
    return false;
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
  return receipt?.removed === true;
}
