import {
  userActivityFeed,
  userFriendsList,
  userProfileView,
} from '@libs/profile-shared-ts/social-result-queries';
import { searchPeople } from '@libs/user-search-shared-ts/search-people-query';
import { friendRequests } from './friend-requests-query';
import { friendships } from './friendships-query';
import { recommendedFriends } from './recommended-friends-query';
import { reportQueue } from './report-queue-query';
import { searchProfiles } from './search-profiles-query';
import { userBlocks } from './user-blocks-query';

export const FRIENDS_QUERIES = [
  friendships,
  friendRequests,
  userBlocks,
  searchProfiles,
  searchPeople,
  recommendedFriends,
  userProfileView,
  userActivityFeed,
  userFriendsList,
  reportQueue,
] as const;
