import { present } from '@platform/assert-shared/present';
import { hasPostgresRowLocking } from '@platform/matchmaking-sql-shared/owner-lock';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import {
  opponentSearchTopics,
  readOpponentSearchAhead,
} from './find-opponent-mutation';
import { MultiplayerGameRepository } from './game-repository';
import { offeredMatchChoices, PLAY_STAKES } from './match-choice';
import {
  type MultiplayerControlArgs,
  multiplayerSpaceControl,
  type PreparedSearchDevice,
  requireMultiplayerDeviceControl,
} from './multiplayer-device-control';
import { readActiveGameSpaces } from './multiplayer-space-access';
import {
  beginOpponentSearch,
  readAlreadyLooking,
  requireSearchRole,
} from './opponent-search';
import {
  readReservation,
  searchReservation,
} from './opponent-search-reservation';
import { readPreparedSearchControl } from './prepared-search-control';
import { requirePreparedSearchLimits } from './prepared-search-limits';
import { utcDayStartMs } from './reconcile-live-games';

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
  const timeControl = await games.ownedTimeControl(
    args.gameId,
    ctx.env.actorId
  );
  return { ...args, timeControl };
}

async function requireFreeSearch(ctx: MutationCtx, nowMs: number) {
  if (await readAlreadyLooking(ctx.tx, ctx.env.actorId, nowMs))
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
  const gates = await Promise.allSettled([
    requireFreeSearch(ctx, nowMs),
    requirePreparedSearchLimits(ctx, nowMs),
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

async function requireFinalAuthority(
  ctx: MutationCtx,
  args: MultiplayerControlArgs,
  permissions: MutationPermissionSnapshot,
  device: PreparedSearchDevice | undefined
) {
  if (device !== undefined) {
    if (hasPostgresRowLocking(ctx.tx)) return;
    return device.confirm();
  }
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
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: preparedSearchArgs,
  readAhead(tx, args, auth, now) {
    if (auth === undefined) return;
    void readReservation(tx, auth.actorId, args.requestId).catch(
      () => undefined
    );
    if (args.spaceId === undefined)
      void readPreparedSearchControl(tx, auth.actorId, args).catch(
        () => undefined
      );
    readOpponentSearchAhead(tx, args, auth, now);
    if (args.phase !== 'prepare' || now === undefined) return;
    void readActiveGameSpaces(tx, auth.actorId).catch(() => undefined);
    void new MultiplayerGameRepository(tx)
      .preparedSearchLimits(auth.actorId, utcDayStartMs(now()))
      .catch(() => undefined);
  },
  prefetchTopics: (args, auth) => opponentSearchTopics(args, auth),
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
    const device = reservation.requireDevice();
    if (args.phase === 'prepare') return reservation.prepare();
    await beginOpponentSearch(ctx, input, undefined, device);
    await requireFinalAuthority(ctx, args, permissions, device);
    reservation.requireLive();
  },
});
