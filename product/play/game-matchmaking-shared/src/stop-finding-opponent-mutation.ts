import { present } from '@platform/assert-shared/present';
import { deleteWaitingIdsQuery } from '@platform/matchmaking-sql-shared/matchmaker-queries';
import { lockOwner } from '@platform/matchmaking-sql-shared/owner-repository';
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
  claimStandaloneDeviceControl,
  type MultiplayerControlArgs,
  multiplayerSpaceControl,
  requireOwnedMultiplayerDeviceControl,
  verifyStandaloneDeviceControl,
} from './multiplayer-device-control';
import {
  checkStopReservation,
  replayWithdrawal,
  withdrawReservation,
} from './opponent-search-reservation';
import { projectOpponentSearch } from './search-projection';

type StopArgs = MultiplayerControlArgs & {
  readonly requestId: string;
  readonly searchId: string;
  readonly pendingFind?: string | undefined;
};

type WaitingSearch = {
  readonly space_id: string | null;
  readonly lease_until_ms: number | null;
};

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

function assertValidPendingFind(actorId: string, args: StopArgs): void {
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
  waiting: WaitingSearch | undefined
) {
  if (waiting === undefined) return;
  if (authority === 'unclaimed' || (spaceId ?? null) !== waiting.space_id)
    throw noSearch();
}

function checkConfirmedTarget(
  args: StopArgs,
  row: WaitingSearch | undefined,
  now: () => number
): void {
  if (
    args.pendingFind !== undefined ||
    args.spaceId !== undefined ||
    args.spaceControl === undefined
  )
    return;
  if (row === undefined) throw noSearch();
  if (
    row.space_id === null &&
    row.lease_until_ms !== null &&
    row.lease_until_ms <= now()
  )
    throw noSearch();
}

async function waitingTarget(ctx: MutationCtx, searchId: string) {
  const [row] = await ctx.tx.query(sql<WaitingSearch>`
    SELECT space_id, lease_until_ms FROM chess_opponent_searches
    WHERE owner_id = ${ctx.env.actorId} AND search_id = ${searchId}
      AND standing = 'waiting' AND deleted_at IS NULL
    LIMIT 1`);
  return row;
}

async function requireStopAuthority(
  ctx: MutationCtx,
  args: StopArgs,
  now: () => number
): Promise<void> {
  const [reservation, row] = await Promise.all([
    checkStopReservation(ctx, args),
    waitingTarget(ctx, args.searchId),
  ]);
  if (reservation !== 'legacy')
    return checkPreparedTarget(reservation, args.spaceId, row);
  checkConfirmedTarget(args, row, now);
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

function removeSearch(ctx: MutationCtx, args: StopArgs, now: () => number) {
  return new SearchCommands(ctx.tx, {
    now,
    schema: OPPONENT_SEARCH_SCHEMA,
  }).stop({
    ownerId: ctx.env.actorId,
    requestId: args.requestId,
    participantId: args.searchId,
  });
}

async function stopServerSearch(
  ctx: MutationCtx,
  args: StopArgs
): Promise<void> {
  const now = () => present(ctx.env.serverNow, 'ctx.env.serverNow')().getTime();
  await requireStopAuthority(ctx, args, now);
  const result = await removeSearch(ctx, args, now);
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

async function replayStop(ctx: MutationCtx, args: StopArgs) {
  try {
    return await replayOpponentSearchReceipt(ctx, args.requestId, 'stop');
  } catch (error) {
    if (
      !(error instanceof MutationError) ||
      error.code !== 'CHESS_REQUEST_REUSED' ||
      args.pendingFind === undefined
    )
      throw error;
    return replayWithdrawal(ctx, { ...args, pendingFind: args.pendingFind });
  }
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
      replayStop(ctx, args),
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

async function withdrawCurrentWait(
  ctx: MutationCtx,
  args: StopArgs,
  authority: 'controlled' | 'unclaimed',
  now: Date
) {
  const ownerId = ctx.env.actorId;
  const [formed, waiting] = await Promise.all([
    ctx.tx.query(sql<{ id: string }>`
      SELECT id FROM matchmaking_matched
      WHERE id = ${args.searchId} AND owner_id = ${ownerId} AND deleted_at IS NULL
      UNION ALL
      SELECT id FROM chess_opponent_searches
      WHERE search_id = ${args.searchId} AND owner_id = ${ownerId}
        AND (standing = 'matched' OR match_id IS NOT NULL) AND deleted_at IS NULL`),
    waitingTarget(ctx, args.searchId),
  ]);
  if (formed.length > 0) return;
  checkPreparedTarget(authority, args.spaceId, waiting);
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const removed = await ctx.tx.query(
    deleteWaitingIdsQuery({ ids: [args.searchId], nowMs, nowIso })
  );
  if (removed.length > 0 && authority === 'unclaimed') throw noSearch();
  if (waiting !== undefined)
    await ctx.tx.run(sql`
      UPDATE chess_opponent_searches
      SET standing = 'ended', updated_at = ${nowIso}, observed_at_ms = ${nowMs}
      WHERE owner_id = ${ownerId} AND search_id = ${args.searchId}
        AND standing = 'waiting' AND match_id IS NULL AND deleted_at IS NULL`);
}

export const withdrawPreparedOpponentSearchMutation = defineMutation({
  name: 'withdrawPreparedOpponentSearch@v1',
  withdrawal: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.strictObject({
    requestId: z.string().min(1),
    searchId: z.string().min(1),
    pendingFind: z.string().min(1),
    spaceId: z.string().min(1).optional(),
    spaceControl: z.strictObject(multiplayerSpaceControl.shape).optional(),
  }),
  async run(ctx, args) {
    const permissions = await readMutationPermissionSnapshot(ctx);
    requireInMutationSnapshot(permissions, PERMISSION.matchmakingStop);
    const ownerId = ctx.env.actorId;
    assertValidPendingFind(ownerId, args);
    if (ctx.env.serverNow === undefined) return;
    const reservation = await withdrawReservation(ctx, args);
    if (reservation === 'withdrawn') return;
    const now = ctx.env.serverNow();
    const iso = now.toISOString();
    const owner = await lockOwner(ctx.tx, ownerId, iso);
    await preventLateFind(ctx, args.pendingFind, iso);
    if (owner.current_id === args.searchId)
      await withdrawCurrentWait(ctx, args, reservation.control, now);
    await reservation.commit(iso);
  },
});

export const confirmedStandaloneStopArgs = z.strictObject({
  requestId: z.string().min(1),
  searchId: z.string().min(1),
  spaceControl: z.strictObject(multiplayerSpaceControl.shape),
});

export const takeControlAndStopOpponentSearchMutation = defineMutation({
  name: 'takeControlAndStopOpponentSearch@v1',
  requiresOnline: true,
  pendingUx: 'pending',
  args: confirmedStandaloneStopArgs,
  async run(ctx, args) {
    const permissions = await readMutationPermissionSnapshot(ctx);
    requireInMutationSnapshot(permissions, PERMISSION.matchmakingStop);
    requireInMutationSnapshot(permissions, PERMISSION.matchmakingUse);
    const serverNow = ctx.env.serverNow;
    if (serverNow === undefined) return;
    const now = () => serverNow().getTime();
    const ownerId = ctx.env.actorId;

    const owner = await lockOwner(ctx.tx, ownerId, serverNow().toISOString());
    if (await replayOpponentSearchReceipt(ctx, args.requestId, 'stop')) return;
    if (owner.current_id !== args.searchId) throw noSearch();
    await checkStopReservation(ctx, args);
    const [target] = await ctx.tx.query(sql<{ lease_until_ms: number }>`
      SELECT lease_until_ms FROM chess_opponent_searches
      WHERE owner_id = ${ownerId} AND search_id = ${args.searchId}
        AND space_id IS NULL AND standing = 'waiting' AND match_id IS NULL
        AND deleted_at IS NULL AND lease_until_ms > ${now()}`);
    if (target === undefined) throw noSearch();
    const result = await removeSearch(ctx, args, now);
    if (!result.removed) throw noSearch();
    await projectOpponentSearch(ctx.tx, ownerId, now());
    if (target.lease_until_ms <= now()) throw noSearch();
    await claimStandaloneDeviceControl(ctx, args.spaceControl);
    if (target.lease_until_ms <= now()) throw noSearch();
  },
});
