import {
  deferredComponent,
  expectSoon,
} from '@platform/async-client/deferred-component';
import { NotificationSourceProvider } from '@product/notifications-client/notification-sources';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { ProfileScreenSlotsProvider } from '@product/profile-client/profile-screen-slots';
import { SearchResultSlotsProvider } from '@product/search-client/search-result-slots';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

import { DeferredFriendsCount } from './deferred-friends-count';
import { FriendRequestDecisionProvider } from './friend-request-decision-state';
import { createFriendsNotificationProvider } from './friends-notification-provider';
import { FriendsProfileRoute } from './friends-profile-routes';
import { NoFriendRequests } from './no-friend-requests';
import type { RecommendedFriendsSection as RecommendedFriendsSectionType } from './recommended-friends-section';
import { useFriendsProfileNavigation } from './use-friends-profile-chrome';

const SILENT_FALLBACK = { fallback: () => null };

const FriendRequestsAside = deferredComponent(
  () => import('./friend-requests-aside'),
  'FriendRequestsAside',
  SILENT_FALLBACK
);
const FriendRequestsEntry = deferredComponent(
  () => import('./friend-requests-entry'),
  'FriendRequestsEntry',
  { fallback: () => <NoFriendRequests /> }
);
const ProfileFriendsPlaying = deferredComponent(
  () => import('./profile-friends-playing'),
  'ProfileFriendsPlaying',
  SILENT_FALLBACK
);
const RecommendedFriendsSection: typeof RecommendedFriendsSectionType =
  deferredComponent(
    () => import('./recommended-friends-section'),
    'RecommendedFriendsSection',
    SILENT_FALLBACK
  );
const SearchFriendResultRow = deferredComponent(
  () => import('./search-friend-result-row'),
  'SearchFriendResultRow',
  SILENT_FALLBACK
);

const PROFILE_SLOTS = {
  count: () => <DeferredFriendsCount />,
  playing: () => <ProfileFriendsPlaying />,
  recommendedFriends: () => <RecommendedFriendsSection />,
  socialEnabled: true,
};

const SEARCH_SLOTS = {
  userRow: (user: UserSearchResult, query: string) => (
    <SearchFriendResultRow user={user} query={query} />
  ),
  aside: () => <FriendRequestsAside />,
  requests: () => {
    expectSoon(SearchFriendResultRow.preload);
    return <FriendRequestsEntry />;
  },
  suggestions: () => {
    expectSoon(SearchFriendResultRow.preload);
    return <RecommendedFriendsSection />;
  },
};

export default function FriendsSession(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const navigate = useFriendsProfileNavigation();
  const canReceive = useCan(PERMISSION.notificationsReceive);
  const sources = createMemo(() =>
    canReceive() ? [createFriendsNotificationProvider()] : []
  );
  return (
    <NotificationSourceProvider sources={sources}>
      <FriendRequestDecisionProvider>
        <ProfileScreenSlotsProvider
          value={{
            ...PROFILE_SLOTS,
            openFriends: () => navigate(FriendsProfileRoute.Friends),
          }}
        >
          <SearchResultSlotsProvider value={SEARCH_SLOTS}>
            {props.children}
          </SearchResultSlotsProvider>
        </ProfileScreenSlotsProvider>
      </FriendRequestDecisionProvider>
    </NotificationSourceProvider>
  );
}
