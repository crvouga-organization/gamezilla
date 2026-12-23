import { userWritten } from '@product/moderation-shared/user-written';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';

const RECOMMENDED_FRIENDS_LIMIT = 12;

const friendRecommendationReasonSchema = z.object({
  code: z.enum([
    'mutual_friends',
    'played_together',
    'shared_space',
    'nearby',
    'same_city',
    'same_region',
    'same_country',
    'same_play_style',
  ]),
  count: z.number().int().min(0).optional(),
  label: userWritten('placeName').optional(),
});

export type FriendRecommendationReason = z.infer<
  typeof friendRecommendationReasonSchema
>;

const recommendedFriendSchema = z.object({
  userId: z.string().min(1),
  username: userWritten('username').nullable(),
  avatarConfig: z.unknown().nullable(),
  distanceKm: z.number().int().min(0).nullable(),
  mutualFriendsCount: z.number().int().min(0),
  score: z.number().int().min(0),
  reasons: z.array(friendRecommendationReasonSchema).max(4),
});

export type RecommendedFriend = z.infer<typeof recommendedFriendSchema>;

const recommendedFriendsResultSchema = z.object({
  recommendations: z
    .array(recommendedFriendSchema)
    .max(RECOMMENDED_FRIENDS_LIMIT),
});

export const recommendedFriends = defineQuery({
  name: 'recommendedFriends',
  params: z.object({
    limit: z.number().int().min(1).max(RECOMMENDED_FRIENDS_LIMIT).default(8),
  }),
  sampleParams: { limit: 8 },
  entryChannel: false,
  sources: [
    'profile',
    'profile_details',
    'profile_privacy_settings',
    'friends_friendships',
    'friends_blocks',
    'friends_requests',
    'friends_reports',
    'spaces_users',
    'chess_multiplayer_games',
    'client_config',
  ],
  result: recommendedFriendsResultSchema,
});
