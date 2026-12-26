import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import * as z from 'zod';
import { MULTIPLAYER_SPEEDS, timeControlOf } from './time-control';

const count = z.number().int().min(0);
const ownParams = z.object({ userId: z.string().min(1) });

export const PROFILE_ACTIVITY_LIMIT = 5;
export const PROFILE_BOARD_LIMIT = 25;
export const PROFILE_BOARD_GAMES_LIMIT = 16;

const standing = z.object({
  person: z.string().min(1),
  wins: count,
  games: count,
  rank: z.number().int().min(1),
});

const board = z.object({
  outsideLeaders: standing.optional(),
  entries: z.array(standing).max(PROFILE_BOARD_LIMIT),
  total: count,
});

const ownerChannel = (params: { readonly userId: string }) => [
  `user:${params.userId}`,
];

const own = {
  params: ownParams,
  sampleParams: { userId: 'player-sample' },
  retention: 'essential',
  sources: ['chess_multiplayer_games'],
  prewarm: ({ actorId }: { readonly actorId: string }) =>
    actorId.length > 0 ? { userId: actorId } : null,
  entryChannel: ownerChannel,
} as const;

export const matchRecord = defineQuery({
  name: 'matchRecord',
  ...own,
  result: z.object({ finished: count, won: count, drawn: count }),
});

const activityEntry = z.object({
  id: z.string().min(1),
  gameId: z.string().nullable(),
  result: z.enum(['won', 'lost', 'draw']),
  startedAt: z.string(),
});

export const matchActivity = defineQuery({
  name: 'matchActivity',
  ...own,
  result: z.object({
    recent: z.array(activityEntry).max(PROFILE_ACTIVITY_LIMIT),
  }),
});

const speed = z.enum(MULTIPLAYER_SPEEDS);
const speedFilter = z.object({ gameId: z.string().min(1).max(128), speed });
const gameBoard = board.extend({
  id: z.string().min(1),
  speeds: z.array(speed).max(MULTIPLAYER_SPEEDS.length).optional(),
});

const leaderboardParams = ownParams.extend({ filter: speedFilter.optional() });
const leaderboardResult = z.object({
  overall: board,
  games: z.array(gameBoard).max(PROFILE_BOARD_GAMES_LIMIT),
  filter: speedFilter.optional(),
});

export const matchLeaderboard = defineQuery<
  'matchLeaderboard',
  z.infer<typeof leaderboardParams>,
  z.infer<typeof leaderboardResult>
>({
  name: 'matchLeaderboard',
  ...own,
  params: leaderboardParams,
  result: leaderboardResult,
});

export type MatchStanding = z.infer<typeof standing>;
export type MatchBoard = z.infer<typeof board>;
export type MatchSpeedFilter = z.infer<typeof speedFilter>;
export type MatchGameBoard = z.infer<typeof gameBoard>;
export type MatchActivityEntry = z.infer<typeof activityEntry>;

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
  searchingAt: z
    .array(z.object({ timeControl: z.string().min(1), searching: count }))
    .optional(),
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

export const PROFILE_MATCH_QUERIES = [
  matchRecord,
  matchActivity,
  matchLeaderboard,
] as const;

export type ClockQueue = NonNullable<
  MatchmakingStatsResult['searchingAt']
>[number];

const MOVES_COUNTED = 40;

function lengthOf(control: string): number | null {
  const clock = timeControlOf(control);
  return clock === null || clock.daysPerMove > 0
    ? null
    : clock.minutes * 60 + clock.incrementSeconds * MOVES_COUNTED;
}

export function nearbyClock(
  asked: string | null | undefined,
  queues: readonly ClockQueue[]
): ClockQueue | null {
  const length = asked ? lengthOf(asked) : null;
  if (length === null) return null;
  const apart = (queue: ClockQueue): number =>
    Math.abs(
      Math.log(
        (lengthOf(queue.timeControl) ?? Number.NaN) / Math.max(1, length)
      )
    );
  return (
    queues
      .filter(
        (queue) =>
          queue.searching > 0 &&
          queue.timeControl !== asked &&
          lengthOf(queue.timeControl) !== null
      )
      .toSorted(
        (a, b) => apart(a) - apart(b) || b.searching - a.searching
      )[0] ?? null
  );
}
