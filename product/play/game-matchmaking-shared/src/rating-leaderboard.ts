import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import { type ClockSpeed, gameSpeed, MULTIPLAYER_SPEEDS } from './time-control';

export const RATING_LEADERS = 25;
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

const params = z.strictObject({
  pool: z.string().min(1).max(128),
  audience: z.enum(['friends', 'everyone']),
});
const rank = z.number().int().positive();
const rating = z.number().int().positive();
const result = z.object({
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
    .max(RATING_LEADERS),
  self: z.object({
    rank: rank.nullable(),
    rating: rating.nullable(),
    games: z.number().int().nonnegative().nullable(),
    hidden: z.boolean(),
  }),
  limited: z.boolean(),
});
export type RatingBoard = z.infer<typeof result>;
export type RatingFilter = z.infer<typeof params>;

export const ratingLeaderboard = defineQuery<
  'ratingLeaderboard',
  RatingFilter,
  RatingBoard
>({
  name: 'ratingLeaderboard',
  params,
  sampleParams: { pool: 'blitz', audience: 'everyone' },
  result,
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
