import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { userWritten } from '@product/moderation-shared/user-written';
import { ACCESS_SOURCES } from '@product/permissions-shared/access-facts';
import { MEMBERSHIP_THEMES } from '@product/permissions-shared/membership-themes';
import * as z from 'zod';
import { playStyleSchema, reactionEmojiSchema } from './social-types';

const count = z.number().int().min(0);

const userParams = z.object({ userId: z.string().min(1) });
const userChannel = (params: { readonly userId: string }) => [
  `user:${params.userId}`,
];

const userProfileViewResultSchema = z.object({
  userId: z.string().min(1),
  username: userWritten('username').nullable(),
  locationLabel: userWritten('placeName').nullable(),
  playStyle: playStyleSchema.nullable(),
  showMembershipBadge: z.boolean().optional(),
  profileTheme: z.enum(MEMBERSHIP_THEMES).optional(),
  joinedAt: z.string().nullable(),
  friendsCount: count.nullable(),
  mutualFriendsCount: count,
  matchesCount: count.nullable(),
  winsCount: count.nullable(),
  distanceKm: z.number().int().min(0).nullable(),
  isPrivateAccount: z.boolean(),
  canViewProfile: z.boolean(),
  canViewActivity: z.boolean(),
  canViewFriends: z.boolean(),
  canViewMatches: z.boolean(),
  canViewStats: z.boolean(),
  canViewPresence: z.boolean(),
  canSendFriendRequest: z.boolean(),
  canInviteToSpace: z.boolean(),
});

export const userProfileView = defineQuery({
  name: 'userProfileView',
  params: userParams,
  sampleParams: { userId: 'player-sample' },
  entryChannel: userChannel,
  sources: [
    'profile',
    'profile_details',
    'profile_privacy_settings',
    'friends_friendships',
    'friends_blocks',
    ...ACCESS_SOURCES,
    'chess_multiplayer_games',
    'game_finished_sessions',
  ],
  result: userProfileViewResultSchema,
});

export type UserProfileViewResult = z.infer<typeof userProfileViewResultSchema>;

const reactionSummarySchema = z.object({
  emoji: reactionEmojiSchema,
  count,
});

const activityFeedItemSchema = z.object({
  id: z.string().min(1),
  targetKey: z.string().min(1),
  kind: z.enum([
    'match',
    'friendship',
    'space',
    'space_joined',
    'lesson',
    'puzzle',
    'publication',
    'joined',
  ]),
  createdAt: z.string(),
  lessonId: z.string().nullable(),
  puzzleTitle: userWritten('puzzleTitle').nullable(),
  gameId: z.string().nullable(),
  matchResult: z.enum(['won', 'lost', 'draw']).nullable(),
  relatedUserId: z.string().nullable(),
  relatedUsername: userWritten('username').nullable(),
  spaceId: z.string().nullable(),
  spaceTitle: userWritten('spaceTitle').nullable(),
  reactions: z.array(reactionSummarySchema),
  myReaction: reactionEmojiSchema.nullable(),
});

export type ActivityFeedItem = z.infer<typeof activityFeedItemSchema>;

export const USER_ACTIVITY_FEED_LIMIT = 30;

const userActivityFeedResultSchema = z.object({
  restricted: z.boolean(),
  items: z.array(activityFeedItemSchema).max(USER_ACTIVITY_FEED_LIMIT),
});

export const userActivityFeed = defineQuery({
  name: 'userActivityFeed',
  params: userParams,
  sampleParams: { userId: 'player-sample' },
  entryChannel: userChannel,
  sources: [
    'profile',
    'profile_privacy_settings',
    'profile_activity_reactions',
    'friends_friendships',
    'friends_blocks',
    'spaces',
    'spaces_users',
    'client_config',
  ],
  result: userActivityFeedResultSchema,
});

const userFriendEntrySchema = z.object({
  userId: z.string().min(1),
  username: userWritten('username').nullable(),
  avatarConfig: z.unknown().nullable(),
  isMutual: z.boolean(),
  relation: z.enum(['self', 'friend', 'outgoing', 'incoming', 'none']),
  liveSpaceId: z.string().nullable(),
  liveSpaceTitle: userWritten('spaceTitle').nullable(),
});

export type UserFriendEntry = z.infer<typeof userFriendEntrySchema>;

export const USER_FRIENDS_LIST_LIMIT = 100;

const userFriendsListResultSchema = z.object({
  restricted: z.boolean(),
  total: count,
  friends: z.array(userFriendEntrySchema).max(USER_FRIENDS_LIST_LIMIT),
});

export const userFriendsList = defineQuery({
  name: 'userFriendsList',
  params: userParams,
  sampleParams: { userId: 'player-sample' },
  entryChannel: userChannel,
  sources: [
    'profile',
    'profile_privacy_settings',
    'friends_friendships',
    'friends_requests',
    'friends_blocks',
    'client_config',
  ],
  result: userFriendsListResultSchema,
});

export type UserFriendsListResult = z.infer<typeof userFriendsListResultSchema>;
