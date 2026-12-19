import { replayOpponentSearchReceipt } from '@libs/game-matchmaking-search-shared-ts/opponent-search-receipt';
import {
  OPPONENT_SEARCH_SCHEMA,
  opponentSearchId,
} from '@libs/game-matchmaking-search-shared-ts/search-config';
import { requireInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { writeReceipt } from '@pkgs/matchmaking-sql-shared-ts/owner-repository';
import { SearchCommands } from '@pkgs/matchmaking-sql-shared-ts/search-commands';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import {
  multiplayerSpaceControl,
  requireOwnedMultiplayerDeviceControl,
} from './multiplayer-device-control';
import { projectOpponentSearch } from './search-projection';

function noSearch() {
  return new MutationError(
    'CHESS_NO_SEARCH',
    'You have no opponent search to stop.'
  );
}

async function requireLocalSearch(ctx: MutationCtx, searchId: string) {
  const waits = await ctx.tx.query(sql<{ id: string }>`
    SELECT id FROM chess_opponent_searches
    WHERE owner_id = ${ctx.env.actorId} AND search_id = ${searchId}
      AND standing = 'waiting' AND deleted_at IS NULL`);
  if (waits.length === 0) throw noSearch();
}

async function preventLateFind(
  ctx: MutationCtx,
  requestId: string,
  iso: string
) {
  const ownerId = ctx.env.actorId;
  const existing = await ctx.tx.query(sql<{ kind: string }>`
    SELECT kind FROM matchmaking_requests
    WHERE owner_id = ${ownerId} AND request_id = ${requestId}
  `);
  if (existing.length) return;
  await writeReceipt(ctx.tx, {
    input: { ownerId, requestId },
    kind: 'begin',
    result: { outcome: 'unavailable', participantId: null },
    iso,
  });
}

export const stopFindingOpponentMutation = defineMutation({
  name: 'stopFindingChessOpponent',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({
    requestId: z.string().min(1),
    searchId: z.string().min(1),
    pendingFind: z.string().min(1).optional(),
    spaceId: z.string().min(1).optional(),
    spaceControl: multiplayerSpaceControl.optional(),
  }),
  async run(ctx, args) {
    await requireInMutation(ctx, PERMISSION.matchmakingStop);
    if (
      args.pendingFind !== undefined &&
      (args.pendingFind === args.requestId ||
        opponentSearchId(ctx.env.actorId, args.pendingFind) !== args.searchId)
    )
      throw noSearch();
    if (await replayOpponentSearchReceipt(ctx, args.requestId, 'stop')) return;
    if (ctx.env.serverNow === undefined) {
      if (args.pendingFind === undefined)
        await requireLocalSearch(ctx, args.searchId);
      return;
    }
    const now = () =>
      present(ctx.env.serverNow, 'ctx.env.serverNow')().getTime();
    await requireOwnedMultiplayerDeviceControl(ctx, args);
    const result = await new SearchCommands(ctx.tx, {
      now,
      schema: OPPONENT_SEARCH_SCHEMA,
    }).stop({
      ownerId: ctx.env.actorId,
      requestId: args.requestId,
      participantId: args.searchId,
    });
    if (!result.removed) {
      const iso = new Date(now()).toISOString();
      const repaired = await ctx.tx.run(sql`
        UPDATE chess_opponent_searches SET standing = 'ended', updated_at = ${iso}
        WHERE owner_id = ${ctx.env.actorId} AND search_id = ${args.searchId}
          AND standing = 'waiting' AND deleted_at IS NULL`);
      if (repaired.changes === 0) {
        if (args.pendingFind === undefined) throw noSearch();
        await preventLateFind(ctx, args.pendingFind, iso);
        return;
      }
    }
    await projectOpponentSearch(ctx.tx, ctx.env.actorId, now());
  },
});
