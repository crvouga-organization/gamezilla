import { present } from '@platform/assert-shared/present';
import { writeReceipt } from '@platform/matchmaking-sql-shared/receipts';
import { SearchCommands } from '@platform/matchmaking-sql-shared/search-commands';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { replayOpponentSearchReceipt } from '@product/game-matchmaking-search-shared/opponent-search-receipt';
import {
  OPPONENT_SEARCH_SCHEMA,
  opponentSearchId,
} from '@product/game-matchmaking-search-shared/search-config';
import {
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import {
  multiplayerSpaceControl,
  requireOwnedMultiplayerDeviceControl,
  verifyStandaloneDeviceControl,
} from './multiplayer-device-control';
import { checkStopReservation } from './opponent-search-reservation';
import { projectOpponentSearch } from './search-projection';

function noSearch() {
  return new MutationError(
    'CHESS_NO_SEARCH',
    'You have no opponent search to stop.'
  );
}

async function hasLocalSearch(
  ctx: MutationCtx,
  searchId: string
): Promise<boolean> {
  const waits = await ctx.tx.query(sql<{ id: string }>`
    SELECT id FROM chess_opponent_searches
    WHERE owner_id = ${ctx.env.actorId} AND search_id = ${searchId}
      AND standing = 'waiting' AND deleted_at IS NULL`);
  return waits.length > 0;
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

function assertValidPendingFind(
  actorId: string,
  args: {
    readonly requestId: string;
    readonly searchId: string;
    readonly pendingFind?: string | undefined;
  }
): void {
  if (args.pendingFind === undefined) return;
  if (
    args.pendingFind === args.requestId ||
    opponentSearchId(actorId, args.pendingFind) !== args.searchId
  ) {
    throw noSearch();
  }
}

function checkPreparedTarget(
  authority: 'unclaimed' | 'controlled',
  spaceId: string | undefined,
  waiting: { readonly space_id: string | null } | undefined
) {
  if (waiting === undefined) return;
  if (authority === 'unclaimed' || (spaceId ?? null) !== waiting.space_id)
    throw noSearch();
}

async function requireStopAuthority(
  ctx: MutationCtx,
  args: {
    readonly requestId: string;
    readonly searchId: string;
    readonly pendingFind?: string | undefined;
    readonly spaceId?: string | undefined;
    readonly spaceControl?: z.infer<typeof multiplayerSpaceControl> | undefined;
  }
): Promise<void> {
  const [reservation, waiting] = await Promise.all([
    checkStopReservation(ctx, args),
    ctx.tx.query(sql<{ readonly space_id: string | null }>`
    SELECT space_id FROM chess_opponent_searches
    WHERE owner_id = ${ctx.env.actorId} AND search_id = ${args.searchId}
      AND standing = 'waiting' AND deleted_at IS NULL
    LIMIT 1`),
  ]);
  const row = waiting[0];
  if (reservation !== 'legacy')
    return checkPreparedTarget(reservation, args.spaceId, row);
  if (row === undefined) {
    await requireOwnedMultiplayerDeviceControl(ctx, args);
    return;
  }
  if (row.space_id !== null) {
    if (
      (args.spaceId !== undefined && args.spaceId !== row.space_id) ||
      (args.spaceId === undefined && args.spaceControl !== undefined)
    ) {
      throw new MutationError(
        'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
        'Use this device before changing the game.'
      );
    }
    await requireOwnedMultiplayerDeviceControl(ctx, args);
    return;
  }
  if (args.spaceId !== undefined) {
    throw new MutationError(
      'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
      'Use this device before changing the game.'
    );
  }
  await verifyStandaloneDeviceControl(ctx, args.spaceControl);
}

async function stopServerSearch(
  ctx: MutationCtx,
  args: {
    readonly requestId: string;
    readonly searchId: string;
    readonly pendingFind?: string | undefined;
    readonly spaceId?: string | undefined;
    readonly spaceControl?: z.infer<typeof multiplayerSpaceControl> | undefined;
  }
): Promise<void> {
  const now = () => present(ctx.env.serverNow, 'ctx.env.serverNow')().getTime();
  await requireStopAuthority(ctx, args);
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
    const checkLocalSearch =
      ctx.env.serverNow === undefined && args.pendingFind === undefined;
    const [permissions, replayed, localSearch] = await Promise.all([
      readMutationPermissionSnapshot(ctx),
      replayOpponentSearchReceipt(ctx, args.requestId, 'stop'),
      checkLocalSearch
        ? hasLocalSearch(ctx, args.searchId)
        : Promise.resolve(true),
    ]);
    requireInMutationSnapshot(permissions, PERMISSION.matchmakingStop);
    assertValidPendingFind(ctx.env.actorId, args);
    if (replayed) return;
    if (ctx.env.serverNow === undefined) {
      if (!localSearch) throw noSearch();
      return;
    }
    await stopServerSearch(ctx, args);
  },
});
