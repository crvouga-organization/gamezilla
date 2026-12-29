import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { composeSubs } from '@product/app-module-shared/compose';
import {
  AppStory,
  type AppStoryProps,
} from '@product/app-root-client/app-story.example';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { NOTIFICATIONS_CLIENT } from '@product/notifications-client/sub-client';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { STORY_PROFILE_VIEW } from '@product/profile-client/profile-social-story.example';
import { PROFILE_CLIENT } from '@product/profile-client/sub-client';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { SEARCH_CLIENT } from '@product/search-client/sub-client';
import {
  seedFriends,
  seedRequest,
} from '@product/spaces-client/example-friendships.example';
import {
  AVERY,
  CASEY,
  JORDAN,
  MORGAN,
  ROBIN,
  SAM,
  seedPeople,
} from '@product/spaces-client/example-people.example';
import {
  GAME_NIGHT,
  ROBINS_SPACE,
  seedSpace,
} from '@product/spaces-client/example-spaces.example';
import { createSpacesClient } from '@product/spaces-client/sub-client';
import { SPACES_SUB } from '@product/spaces-shared/sub';
import type { JSX } from '@solidjs/web';
import { FRIENDS_CLIENT } from './sub-client';

const FRIENDS_APP = composeSubs([
  AUTH_SUB,
  BILLING_SUB,
  PROFILE_SUB,
  CLIENT_CONFIG_SUB,
  SPACES_SUB,
  FRIENDS_SUB,
  NOTIFICATIONS_SUB,
  PERMISSIONS_SUB,
]);

const SUBS = [
  PROFILE_CLIENT,
  createSpacesClient({ registry: { games: [], clients: [] } }),
  FRIENDS_CLIENT,
  NOTIFICATIONS_CLIENT,
  SEARCH_CLIENT,
];

const FRIENDS = [
  seedPeople,
  seedFriends(JORDAN, MORGAN, ROBIN),
  seedRequest(SAM, AVERY),
  seedRequest(AVERY, CASEY),
  seedSpace(GAME_NIGHT),
  seedSpace(ROBINS_SPACE),
];

const FRIENDS_TAB = {
  restricted: false,
  total: 3,
  friends: [
    { person: JORDAN, space: GAME_NIGHT },
    { person: MORGAN, space: GAME_NIGHT },
    { person: ROBIN, space: ROBINS_SPACE },
  ].map(({ person, space }) => ({
    userId: person.id,
    username: person.username,
    avatarConfig: null,
    isMutual: false,
    relation: 'friend',
    liveSpaceId: space.id,
    liveSpaceTitle: space.title,
  })),
};

export const HOSTS_UNANSWERED = {
  userActivityFeed: { restricted: false, items: [] },
  userFriendsList: FRIENDS_TAB,
};

export const FREE_TO_PLAY = {
  ...HOSTS_UNANSWERED,
  onlineSpaceHosts: { spaceIds: [] },
  userProfileView: {
    ...STORY_PROFILE_VIEW,
    userId: JORDAN.id,
    username: JORDAN.username,
    canInviteToSpace: true,
  },
};

const FRIENDS_ONLINE = {
  ...HOSTS_UNANSWERED,
  onlineSpaceHosts: { spaceIds: [GAME_NIGHT.id, ROBINS_SPACE.id] },
};

export function friendsApp(
  shown: Partial<Pick<AppStoryProps, 'path' | 'synced' | 'answers'>> = {}
): () => JSX.Element {
  return () => (
    <AppStory
      path={shown.path ?? '/profile/friends'}
      app={FRIENDS_APP}
      subs={SUBS}
      synced={shown.synced ?? FRIENDS}
      answers={shown.answers ?? FRIENDS_ONLINE}
    />
  );
}
