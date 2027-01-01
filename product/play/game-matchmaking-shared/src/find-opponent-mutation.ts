import {
  isJoinResult,
  readReceipt,
} from '@platform/matchmaking-sql-shared/receipts';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import { matchChoiceOf, PLAY_STAKES, stakesOf } from './match-choice';
import {
  multiplayerSpaceControl,
  readStandaloneDeviceControl,
} from './multiplayer-device-control';
import {
  beginOpponentSearch,
  readAlreadyLooking,
  readSearchGates,
  readSearchRatingAhead,
} from './opponent-search';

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
  readAhead(tx, args, auth) {
    if (auth === undefined) return;
    void readReceipt(
      tx,
      { ownerId: auth.actorId, requestId: args.requestId },
      'begin',
      isJoinResult
    ).catch(() => undefined);
    void readAlreadyLooking(tx, auth.actorId).catch(() => undefined);
    if (args.spaceId === undefined) {
      void readStandaloneDeviceControl(tx, auth.actorId).catch(() => undefined);
    }
    const pool = matchChoiceOf(args.timeControl)?.ratingPool;
    if (pool !== undefined) {
      void readSearchRatingAhead(tx, auth.actorId, pool).catch(() => undefined);
    }
  },
  prefetchTopics: (args, auth) => [
    {
      table: 'chess_opponent_searches',
      row: { owner_id: auth.actorId },
      ...(args.spaceId === undefined ? {} : { dependsOnTables: ['spaces'] }),
      match: (row) => row['owner_id'] === auth.actorId,
    },
  ],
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
    const [game, gates] = await Promise.all([
      new MultiplayerGameRepository(ctx.tx).owned(args.gameId, ctx.env.actorId),
      readSearchGates(ctx, {
        requestId: args.requestId,
        spaceId: args.spaceId,
      }),
    ]);
    await beginOpponentSearch(
      ctx,
      {
        requestId: args.requestId,
        timeControl: game.time_control ?? '',
        stakes: stakesOf(args),
        spaceId: args.spaceId,
        spaceControl: args.spaceControl,
      },
      gates
    );
  },
});
