import {
  userActivityFeed,
  userFriendsList,
  userProfileView,
} from '@product/profile-shared/social-result-queries';
import { userAchievements } from '@product/profile-shared/user-achievements-query';
import { searchPeople } from '@product/user-search-shared/search-people-query';
import { friendActivity } from './friend-activity-query';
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
  friendActivity,
  userAchievements,
  userProfileView,
  userActivityFeed,
  userFriendsList,
  reportQueue,
] as const;
