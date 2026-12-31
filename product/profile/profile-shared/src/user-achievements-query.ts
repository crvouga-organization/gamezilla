import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { ACCESS_SOURCES } from '@product/permissions-shared/access-facts';
import * as z from 'zod';

const games = z.array(z.string().min(1));
const achievementFacts = z.object({
  played: games,
  won: games,
  inSpaces: games,
  drew: z.boolean(),
  rematched: z.boolean(),
  gainedRating: z.boolean(),
  sharedWin: z.boolean(),
});

export type AchievementFacts = z.infer<typeof achievementFacts>;

export const userAchievements = defineQuery({
  name: 'userAchievements',
  params: z.strictObject({ userId: z.string().min(1) }),
  sampleParams: { userId: 'player-sample' },
  entryChannel: ({ userId }) => [`user:${userId}`],
  sources: [
    'chess_multiplayer_games',
    'game_finished_sessions',
    'friends_friendships',
    'friends_blocks',
    'profile_privacy_settings',
    ...ACCESS_SOURCES,
  ],
  result: achievementFacts,
});
