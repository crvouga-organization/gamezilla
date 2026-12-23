import { userWritten } from '@product/moderation-shared/user-written';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';

const RECOMMENDED_SPACES_LIMIT = 10;

const spaceRecommendationReasonSchema = z.enum([
  'friends_inside',
  'hosted_by_friend',
  'nearby_host',
  'active_now',
]);

export type SpaceRecommendationReason = z.infer<
  typeof spaceRecommendationReasonSchema
>;

const recommendedSpaceSchema = z.object({
  spaceId: z.string().min(1),
  title: userWritten('spaceTitle').nullable(),
  hostId: z.string().min(1),
  hostUsername: userWritten('username').nullable(),
  hostAvatarConfig: z.unknown().nullable(),
  participantCount: z.number().int().min(0),
  friendsInsideCount: z.number().int().min(0),
  hostLocationLabel: userWritten('placeName').nullable(),
  reason: spaceRecommendationReasonSchema,
  score: z.number().int().min(0),
});

export type RecommendedSpace = z.infer<typeof recommendedSpaceSchema>;

const recommendedSpacesResultSchema = z.object({
  spaces: z.array(recommendedSpaceSchema).max(RECOMMENDED_SPACES_LIMIT),
});

export const recommendedSpaces = defineQuery({
  name: 'recommendedSpaces',
  params: z.object({
    limit: z.number().int().min(1).max(RECOMMENDED_SPACES_LIMIT).default(6),
  }),
  sampleParams: { limit: 6 },
  entryChannel: false,
  result: recommendedSpacesResultSchema,
});
