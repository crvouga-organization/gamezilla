import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import * as z from 'zod';

const count = z.number().int().min(0);

const MATCHMAKING_STATS_REFRESH_MS = 10_000;

const matchmakingStatsParamsSchema = z.object({
  gameId: z.string().min(1).max(128),
  timeControl: z.string().min(1).max(64).nullable(),
});

const matchmakingStatsResultSchema = z.object({
  onlinePlayers: count,
  searchingInGame: count,
  activeGames: count,
  typicalWaitSeconds: count.nullable(),
});

export type MatchmakingStatsResult = z.infer<
  typeof matchmakingStatsResultSchema
>;

export const matchmakingStats = defineQuery({
  name: 'matchmakingStats',
  params: matchmakingStatsParamsSchema,
  sampleParams: { gameId: 'game-sample', timeControl: '5+0' },
  entryChannel: false,
  staleAfterMs: MATCHMAKING_STATS_REFRESH_MS,
  result: matchmakingStatsResultSchema,
});
