import { useScreenActive } from '@platform/clock-client/display-refresh';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useLiveSocket } from '@product/app-env-client/server-need';
import type { Friend } from '@product/friends-shared/friends-types';
import { storedText } from '@product/moderation-shared/user-written';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useFirstSyncError } from '@product/profile-client/use-first-sync-error';
import { useLiveSpacesByPerson } from '@product/spaces-client/use-live-spaces-by-person';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useFriendActivity } from './friend-activity';
import { FriendRequestsAside } from './friend-requests-aside';
import { FriendRequestsEntry } from './friend-requests-entry';
import { FriendsListScreenView } from './friends-list-screen-view';
import {
  type FriendInRoom,
  FriendRoomJoinView,
  FriendRoomStatusView,
  liveFriendsFirst,
  roomsByFriend,
  usePlayingRooms,
} from './friends-playing-now';
import { FriendsRefusedChangeNotice } from './friends-refused-change-notice';
import { usePlayWithFriend } from './play-with-friend';
import { RecommendedFriendsSection } from './recommended-friends-section';
import { useFriendsListPresenceCues } from './use-friend-presence-cues';
import { useFriendRequests } from './use-friend-requests';
import { useFriends } from './use-friends';

function useFriendsListNavigation() {
  const router = useRouter();
  return {
    onOpenFriend: (friend: Friend) =>
      router.push({
        pathname: '/profile/user/[userId]',
        params: {
          userId: friend.userId,
          username: storedText(friend.username),
          avatarConfig: friend.avatarConfig ?? '',
        },
      }),
    onFindFriends: () => router.push('/search'),
  };
}

function FriendLiveStatusCell(props: {
  readonly live: FriendInRoom | undefined;
}): JSX.Element | null {
  return (
    <Show when={props.live}>
      {(entry) => (
        <FriendRoomStatusView room={entry().room} hosting={entry().hosting} />
      )}
    </Show>
  );
}

function FriendsListContainer(): JSX.Element {
  useLiveSocket('friends-list', useScreenActive());
  const engine = useSyncEngine();
  const firstSyncError = useFirstSyncError();
  const friendsState = useFriends();
  const recent = useFriendActivity();
  const invite = usePlayWithFriend();
  const navigation = useFriendsListNavigation();
  const live = useLiveSpacesByPerson();
  useFriendsListPresenceCues({
    friends: friendsState.friends,
    live: live.byPerson,
    isLoading: () => friendsState.isLoading() || live.isLoading(),
  });
  const ordered = createMemo(() =>
    liveFriendsFirst(friendsState.friends(), live.byPerson())
  );
  const rooms = usePlayingRooms(friendsState.friends, live);
  const roomOf = createMemo(() => roomsByFriend(rooms()));
  const requests = useFriendRequests();
  const waiting = createMemo(
    () => requests.incoming().length > 0 || requests.outgoing().length > 0
  );
  const status = () => {
    if (friendsState.isLoading() || live.isLoading()) return 'loading';
    return firstSyncError() ? 'failed' : 'ready';
  };
  return (
    <FriendsListScreenView
      status={status()}
      friends={ordered()}
      recent={recent()}
      onPlay={invite}
      notice={<FriendsRefusedChangeNotice />}
      aside={waiting() ? <FriendRequestsAside /> : undefined}
      suggestions={<RecommendedFriendsSection />}
      requests={<FriendRequestsEntry />}
      friendStatus={(friend) => (
        <FriendLiveStatusCell live={roomOf().get(friend.userId)} />
      )}
      playing={(friend) => live.byPerson().has(friend.userId)}
      friendTrailing={(friend) => (
        <FriendRoomJoinView
          friend={friend}
          room={roomOf().get(friend.userId)?.room}
        />
      )}
      onOpenFriend={navigation.onOpenFriend}
      onFindFriends={navigation.onFindFriends}
      onRetry={() => engine.refreshQueries()}
    />
  );
}

/** `/profile/friends`: wires `FriendsListScreenView` to permissions and sync. */
export function FriendsListScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.friendsUse);
  const navigation = useFriendsListNavigation();
  return (
    <DecisionGate
      decision={decision()}
      subject="friends"
      denied={(denial) => (
        <FriendsListScreenView
          status="ready"
          friends={[]}
          denial={denial}
          onOpenFriend={navigation.onOpenFriend}
          onFindFriends={navigation.onFindFriends}
          onRetry={() => Promise.resolve()}
        />
      )}
    >
      <FriendsListContainer />
    </DecisionGate>
  );
}
