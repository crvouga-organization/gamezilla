import { CLIENT_CONFIG_SUB } from '@libs/app-config-shared-ts/sub';
import {
  AppStory,
  type AppStoryProps,
} from '@libs/app-root-client-ts/app-story.example';
import { AUTH_SUB } from '@libs/auth-shared-ts/sub';
import { BILLING_SUB } from '@libs/billing-shared-ts/sub';
import { FRIENDS_SUB } from '@libs/friends-shared-ts/sub';
import { NOTIFICATIONS_CLIENT } from '@libs/notifications-client-ts/sub-client';
import { NOTIFICATIONS_SUB } from '@libs/notifications-shared-ts/sub';
import { PERMISSIONS_SUB } from '@libs/permissions-shared-ts/sub';
import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import { PROFILE_SUB } from '@libs/profile-shared-ts/sub';
import { SEARCH_CLIENT } from '@libs/search-client-ts/sub-client';
import {
  seedFriends,
  seedRequest,
} from '@libs/spaces-client-ts/example-friendships.example';
import {
  AVERY,
  CASEY,
  JORDAN,
  MORGAN,
  ROBIN,
  SAM,
  seedPeople,
} from '@libs/spaces-client-ts/example-people.example';
import {
  GAME_NIGHT,
  ROBINS_SPACE,
  seedSpace,
} from '@libs/spaces-client-ts/example-spaces.example';
import { createSpacesClient } from '@libs/spaces-client-ts/sub-client';
import { SPACES_SUB } from '@libs/spaces-shared-ts/sub';
import { composeSubs } from '@libs/sub-shared-ts/compose';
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
