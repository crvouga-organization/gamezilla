import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { EntryOperation } from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { Friend } from '@product/friends-shared/friends-types';
import { storedText } from '@product/moderation-shared/user-written';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useFirstSyncError } from '@product/profile-client/use-first-sync-error';
import { FriendLiveSpaceJoinView } from '@product/spaces-client/friend-live-space';
import { useLiveSpacesByPerson } from '@product/spaces-client/use-live-spaces-by-person';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { FriendRequestsAside } from './friend-requests-aside';
import { FriendRequestsEntry } from './friend-requests-entry';
import { FriendsListScreenView } from './friends-list-screen-view';
import {
  type FriendInRoom,
  FriendRoomStatusView,
  liveFriendsFirst,
  roomsByFriend,
  usePlayingRooms,
} from './friends-playing-now';
import { FriendsRefusedChangeNotice } from './friends-refused-change-notice';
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

function FriendLiveTrailing(props: {
  readonly live: FriendInRoom | undefined;
  readonly friendUserId: string;
}): JSX.Element {
  return (
    <Show when={props.live} fallback={<EntryOperation operation="visit" />}>
      {(entry) => (
        <FriendLiveSpaceJoinView
          action={entry().room.action}
          onPress={entry().room.onJoin}
          hostAccountId={props.friendUserId}
        />
      )}
    </Show>
  );
}

function FriendsListContainer(): JSX.Element {
  const engine = useSyncEngine();
  const firstSyncError = useFirstSyncError();
  const friendsState = useFriends();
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
  const rooms = usePlayingRooms(friendsState.friends);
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
      notice={<FriendsRefusedChangeNotice />}
      aside={waiting() ? <FriendRequestsAside /> : undefined}
      suggestions={<RecommendedFriendsSection />}
      requests={<FriendRequestsEntry />}
      friendStatus={(friend) => (
        <FriendLiveStatusCell live={roomOf().get(friend.userId)} />
      )}
      playing={(friend) => live.byPerson().has(friend.userId)}
      friendTrailing={(friend) => (
        <FriendLiveTrailing
          live={roomOf().get(friend.userId)}
          friendUserId={friend.userId}
        />
      )}
      onOpenFriend={navigation.onOpenFriend}
      onFindFriends={navigation.onFindFriends}
      onRetry={() => void engine.refreshQueries()}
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
          onRetry={() => undefined}
        />
      )}
    >
      <FriendsListContainer />
    </DecisionGate>
  );
}
