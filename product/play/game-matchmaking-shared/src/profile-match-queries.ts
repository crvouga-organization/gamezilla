import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import { type ClockSpeed, gameSpeed, MULTIPLAYER_SPEEDS } from './time-control';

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

const MATCHED_GAMES = 'chess_multiplayer_games';
const PLAYED_GAMES = [MATCHED_GAMES, 'game_finished_sessions'] as const;

const own = {
  params: ownParams,
  sampleParams: { userId: 'player-sample' },
  retention: 'essential',
  prewarm: ({ actorId }: { readonly actorId: string }) =>
    actorId.length > 0 ? { userId: actorId } : null,
  entryChannel: ownerChannel,
} as const;

export const matchRecord = defineQuery({
  name: 'matchRecord',
  ...own,
  sources: PLAYED_GAMES,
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
  sources: PLAYED_GAMES,
  result: z.object({
    recent: z.array(activityEntry).max(PROFILE_ACTIVITY_LIMIT),
  }),
});

const HEAD_TO_HEAD_STALE_MS = 60 * 60_000;

const headToHeadGame = z.object({
  gameId: z.string().min(1).nullable(),
  played: count,
  won: count,
  lost: count,
  drawn: count,
});

const headToHeadResult = z.object({
  countedUntil: z.iso.datetime().nullable(),
  games: z.array(headToHeadGame),
});

export const headToHead = defineQuery({
  name: 'headToHead',
  params: ownParams,
  sampleParams: { userId: 'player-sample' },
  sources: PLAYED_GAMES,
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`],
  staleAfterMs: HEAD_TO_HEAD_STALE_MS,
  result: headToHeadResult,
});

export type HeadToHead = z.infer<typeof headToHeadResult>;
export type HeadToHeadGame = z.infer<typeof headToHeadGame>;
export type HeadToHeadScore = Omit<HeadToHeadGame, 'gameId'>;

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
  sources: [MATCHED_GAMES],
  params: leaderboardParams,
  result: leaderboardResult,
});

export type MatchStanding = z.infer<typeof standing>;
export type MatchBoard = z.infer<typeof board>;
export type MatchSpeedFilter = z.infer<typeof speedFilter>;
export type MatchGameBoard = z.infer<typeof gameBoard>;
export type MatchActivityEntry = z.infer<typeof activityEntry>;

export const PUZZLE_POOL_PREFIX = 'puzzles:';

export type RatingPoolChoice = {
  readonly gameId: string;
  readonly pool: string;
  readonly kind: ClockSpeed | 'game' | 'puzzles';
};

export function ratingPoolChoices(rules: TurnGames): RatingPoolChoice[] {
  const choices: RatingPoolChoice[] = [];
  for (const game of rules.games) {
    const gameId = game.rules.id;
    const { matchmaking, puzzles } = game.capabilities;
    if (matchmaking) {
      const speeds = matchmaking.clockChoices
        ? MULTIPLAYER_SPEEDS
        : (['game'] as const);
      for (const kind of speeds)
        choices.push({
          gameId,
          kind,
          pool: gameSpeed(matchmaking.namespace, kind),
        });
    }
    if (puzzles)
      choices.push({
        gameId,
        kind: 'puzzles',
        pool: PUZZLE_POOL_PREFIX + puzzles.namespace,
      });
  }
  return choices;
}

const ratingParams = z.strictObject({
  pool: z.string().min(1).max(128),
  audience: z.enum(['friends', 'everyone']),
});
const rank = z.number().int().positive();
const rating = z.number().int().positive();
const ratingResult = z.object({
  entries: z
    .array(
      z.object({
        person: z.string(),
        name: z.string(),
        mine: z.boolean(),
        rank,
        rating,
      })
    )
    .max(PROFILE_BOARD_LIMIT),
  self: z.object({
    rank: rank.nullable(),
    rating: rating.nullable(),
    games: count.nullable(),
    hidden: z.boolean(),
  }),
  limited: z.boolean(),
});
export type RatingBoard = z.infer<typeof ratingResult>;
export type RatingFilter = z.infer<typeof ratingParams>;

export const ratingLeaderboard = defineQuery<
  'ratingLeaderboard',
  RatingFilter,
  RatingBoard
>({
  name: 'ratingLeaderboard',
  params: ratingParams,
  sampleParams: { pool: 'blitz', audience: 'everyone' },
  result: ratingResult,
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`],
  sources: [
    'chess_multiplayer_ratings',
    'chess_puzzle_profiles',
    'profile',
    'profile_privacy_settings',
    'friends_friendships',
    'friends_blocks',
  ],
});

const MATCHMAKING_STATS_REFRESH_MS = 10_000;
export const MATCHMAKING_ONLINE_COUNT_LIMIT = 1_000;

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
  headToHead,
  ratingLeaderboard,
] as const;
