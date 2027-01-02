import {
  isJoinResult,
  readReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationReadAheadAuth,
  TopicPrefetchRow,
} from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import { matchChoiceOf, PLAY_STAKES, stakesOf } from './match-choice';
import {
  multiplayerSpaceControl,
  readStandaloneDeviceControl,
} from './multiplayer-device-control';
import { readActiveGameSpaces } from './multiplayer-space-access';
import {
  beginOpponentSearch,
  readAlreadyLooking,
  readSearchGates,
  readSearchRatingAhead,
} from './opponent-search';
import { readSearchGateGames, utcDayStartMs } from './reconcile-live-games';

type SearchReadArgs = {
  readonly spaceId?: string | undefined;
  readonly requestId: string;
  readonly phase?: 'prepare' | 'activate';
} & ({ readonly timeControl: string } | { readonly gameId: string });

export function readOpponentSearchAhead(
  tx: MutationDb,
  args: SearchReadArgs,
  auth?: MutationReadAheadAuth,
  now?: () => number
) {
  if (auth === undefined) return;
  const ownerId = auth.actorId;
  void readReceipt(
    tx,
    { ownerId, requestId: args.requestId },
    'begin',
    isJoinResult
  ).catch(() => undefined);
  void readAlreadyLooking(tx, ownerId).catch(() => undefined);
  if (args.spaceId === undefined && args.phase === undefined)
    void readStandaloneDeviceControl(tx, ownerId).catch(() => undefined);
  if (args.phase !== 'prepare' && now !== undefined) {
    void readSearchGateGames(tx, ownerId, utcDayStartMs(now())).catch(
      () => undefined
    );
    void readActiveGameSpaces(tx, ownerId).catch(() => undefined);
  }
  const rating = (timeControl: string) => {
    if (args.phase === 'prepare') return;
    const pool = matchChoiceOf(timeControl)?.ratingPool;
    if (pool !== undefined)
      void readSearchRatingAhead(tx, ownerId, pool).catch(() => undefined);
  };
  if ('timeControl' in args) return rating(args.timeControl);
  void new MultiplayerGameRepository(tx)
    .ownedTimeControl(args.gameId, ownerId)
    .then(rating)
    .catch(() => undefined);
}

export function opponentSearchTopics(
  args: SearchReadArgs,
  auth: MutationReadAheadAuth
): readonly TopicPrefetchRow[] {
  if (args.phase === 'prepare') return [];
  return [
    {
      table: 'chess_opponent_searches',
      row: { owner_id: auth.actorId },
      ...(args.spaceId === undefined ? {} : { dependsOnTables: ['spaces'] }),
      match: (row) => row['owner_id'] === auth.actorId,
    },
  ];
}

export const findOpponentMutation = defineMutation({
  name: 'findChessOpponent',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({
    spaceId: z.string().min(1).optional(),
    spaceControl: multiplayerSpaceControl.optional(),
    requestId: z.string().min(1),
    timeControl: z.string().min(1).max(32),
    stakes: z.enum(PLAY_STAKES).optional(),
  }),
  readAhead: (tx, args, auth, now) =>
    readOpponentSearchAhead(tx, args, auth, now),
  prefetchTopics: (args, auth) => opponentSearchTopics(args, auth),
  run: (ctx, args) => beginOpponentSearch(ctx, args),
});

export const findNewOpponentMutation = defineMutation({
  name: 'findNewChessOpponent',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({
    spaceId: z.string().min(1).optional(),
    spaceControl: multiplayerSpaceControl.optional(),
    requestId: z.string().min(1),
    gameId: z.string().min(1),
    stakes: z.enum(PLAY_STAKES).optional(),
  }),
  async run(ctx, args) {
    const [timeControl, gates] = await Promise.all([
      new MultiplayerGameRepository(ctx.tx).ownedTimeControl(
        args.gameId,
        ctx.env.actorId
      ),
      readSearchGates(ctx, {
        requestId: args.requestId,
        spaceId: args.spaceId,
      }),
    ]);
    await beginOpponentSearch(
      ctx,
      {
        requestId: args.requestId,
        timeControl,
        stakes: stakesOf(args),
        spaceId: args.spaceId,
        spaceControl: args.spaceControl,
      },
      gates
    );
  },
});
