import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { userWritten } from '@product/moderation-shared/user-written';
import { playStyleSchema } from '@product/profile-shared/social-types';
import * as z from 'zod';
import {
  USER_SEARCH_MAX_LENGTH,
  USER_SEARCH_MAX_RESULTS,
} from './user-search-types';

const searchPeopleHitSchema = z.object({
  userId: z.string().min(1),
  username: userWritten('username'),
  avatarConfig: z.string().nullable(),
  displayName: z.string().nullable(),
  locationLabel: userWritten('placeName').nullable(),
  playStyle: playStyleSchema.nullable(),
});

export type SearchPeopleHit = z.infer<typeof searchPeopleHitSchema>;

const searchPeopleResultSchema = z.object({
  results: z.array(searchPeopleHitSchema).max(USER_SEARCH_MAX_RESULTS),
});

export type SearchPeopleResult = z.infer<typeof searchPeopleResultSchema>;

export const searchPeople = defineQuery({
  name: 'searchPeople',
  params: z.object({
    query: z.string().min(1).max(USER_SEARCH_MAX_LENGTH),
  }),
  sampleParams: { query: 'a' },
  entryChannel: false,
  retention: 'opportunistic',
  sources: [
    'profile',
    'profile_details',
    'profile_privacy_settings',
    'friends_friendships',
    'friends_blocks',
  ],
  result: searchPeopleResultSchema,
});
