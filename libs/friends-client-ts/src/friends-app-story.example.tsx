import {
  AVERY,
  CASEY,
  GAME_NIGHT,
  JORDAN,
  MORGAN,
  ROBIN,
  ROBINS_SPACE,
  SAM,
  seedFriends,
  seedPeople,
  seedRequest,
  seedSpace,
} from '@libs/app-root-client-ts/app-people.example';
import {
  AppStory,
  type AppStoryProps,
} from '@libs/app-root-client-ts/app-story.example';
import { NOTIFICATIONS_CLIENT } from '@libs/notifications-client-ts/sub-client';
import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import { SEARCH_CLIENT } from '@libs/search-client-ts/sub-client';
import { createSpacesClient } from '@libs/spaces-client-ts/sub-client';
import type { JSX } from '@solidjs/web';
import { FRIENDS_CLIENT } from './sub-client';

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

/** The app where Avery has friends, two of them hosting live spaces. */
export function friendsApp(
  app: Partial<Pick<AppStoryProps, 'path' | 'data'>> = {}
): () => JSX.Element {
  return () => (
    <AppStory
      path="/profile/friends"
      signedIn
      data={FRIENDS}
      answers={{
        onlineSpaceHosts: { spaceIds: [GAME_NIGHT.id, ROBINS_SPACE.id] },
      }}
      subs={SUBS}
      {...app}
    />
  );
}
