import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import { requireMatchedGameLimitsInMutation } from '@product/permissions-shared/matched-game-allowance';
import {
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import { offeredMatchChoices, PLAY_STAKES } from './match-choice';
import {
  type MultiplayerControlArgs,
  multiplayerSpaceControl,
  requireMultiplayerDeviceControl,
  verifyStandaloneDeviceControl,
} from './multiplayer-device-control';
import { beginOpponentSearch, requireSearchRole } from './opponent-search';
import { searchReservation } from './opponent-search-reservation';

const common = {
  phase: z.enum(['prepare', 'activate']),
  spaceId: z.string().min(1).optional(),
  spaceControl: multiplayerSpaceControl.optional(),
  requestId: z.string().min(1),
  stakes: z.enum(PLAY_STAKES).optional(),
};
const preparedSearchArgs = z.union([
  z.strictObject({ ...common, timeControl: z.string().min(1).max(32) }),
  z.strictObject({ ...common, gameId: z.string().min(1) }),
]);

async function searchInput(
  ctx: MutationCtx,
  args: z.infer<typeof preparedSearchArgs>
) {
  if ('timeControl' in args) return args;
  const games = new MultiplayerGameRepository(ctx.tx);
  const game = await games.owned(args.gameId, ctx.env.actorId);
  return { ...args, timeControl: game.time_control ?? '' };
}

async function requireFreeSearch(ctx: MutationCtx, nowMs: number) {
  const [live] = await ctx.tx.query(sql<{ id: string }>`
    SELECT id FROM chess_opponent_searches
    WHERE owner_id = ${ctx.env.actorId} AND standing = 'waiting' AND deleted_at IS NULL
      AND (lease_until_ms IS NULL OR lease_until_ms > ${nowMs}) LIMIT 1`);
  if (live !== undefined)
    throw new MutationError(
      'CHESS_ALREADY_LOOKING',
      'You are already looking for an opponent.'
    );
}

async function checkPreparation(
  ctx: MutationCtx,
  args: MultiplayerControlArgs & { readonly timeControl: string },
  permissions: MutationPermissionSnapshot,
  nowMs: number
) {
  const games = new MultiplayerGameRepository(ctx.tx);
  const gates = await Promise.allSettled([
    requireFreeSearch(ctx, nowMs),
    requireMatchedGameLimitsInMutation(ctx, (sinceMs) =>
      games.searchLimits(ctx.env.actorId, sinceMs)
    ),
    args.spaceId === undefined
      ? undefined
      : requireSearchRole(ctx, args.spaceId, permissions),
  ]);
  for (const gate of gates) if (gate.status === 'rejected') throw gate.reason;
  if (args.spaceId !== undefined)
    await requireMultiplayerDeviceControl(ctx, args);
  if (
    !offeredMatchChoices(requireTurnGames(ctx.env)).some(
      (choice) => choice.id === args.timeControl
    )
  )
    throw new MutationError(
      'CHESS_TIME_CONTROL_NOT_OFFERED',
      `${args.timeControl} is not an offered time control.`
    );
}

function checkStandaloneControl(
  ctx: MutationCtx,
  args: MultiplayerControlArgs,
  unclaimed: boolean
) {
  if (args.spaceId !== undefined) return;
  if (unclaimed && args.spaceControl !== undefined) return;
  return verifyStandaloneDeviceControl(ctx, args.spaceControl);
}

async function requireFinalAuthority(
  ctx: MutationCtx,
  args: MultiplayerControlArgs,
  permissions: MutationPermissionSnapshot,
  activationEpoch: number | null
) {
  if (activationEpoch !== null)
    return verifyStandaloneDeviceControl(ctx, args.spaceControl, {
      epoch: activationEpoch,
      lock: true,
    });
  const spaceId = present(args.spaceId, 'a space reservation needs a space');
  const withoutCachedMembership: MutationCtx = {
    env: ctx.env,
    tx: {
      query: (query) => ctx.tx.query(query),
      run: (query) => ctx.tx.run(query),
    },
  };
  await requireSearchRole(withoutCachedMembership, spaceId, permissions);
  await requireMultiplayerDeviceControl(ctx, args);
}

export const preparedOpponentSearchMutation = defineMutation({
  name: 'preparedOpponentSearch@v1',
  requiresOnline: true,
  pendingUx: 'pending',
  args: preparedSearchArgs,
  async run(ctx, args) {
    const permissions = await readMutationPermissionSnapshot(ctx);
    requireInMutationSnapshot(permissions, PERMISSION.matchmakingUse);
    const now = ctx.env.serverNow;
    if (now === undefined) return;
    const input = await searchInput(ctx, args);
    const reservation = await searchReservation(ctx, input, now);
    if (reservation === 'started') return;
    if (args.phase === 'prepare')
      await checkPreparation(ctx, input, permissions, now().getTime());
    else reservation.requireLive();
    await checkStandaloneControl(ctx, args, reservation.unclaimed);
    if (args.phase === 'prepare') return reservation.prepare();
    await beginOpponentSearch(ctx, input);
    await requireFinalAuthority(
      ctx,
      args,
      permissions,
      reservation.activationEpoch
    );
    reservation.requireLive();
  },
});
