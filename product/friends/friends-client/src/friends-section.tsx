import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Friend } from '@product/friends-shared/friends-types';
import { useLiveSpacesByPerson } from '@product/spaces-client/use-live-spaces-by-person';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { FriendUserRow } from './friend-user-row';
import {
  FriendRoomStatusView,
  liveFriendsFirst,
  roomsByFriend,
  usePlayingRooms,
} from './friends-playing-now';
import {
  FriendsProfileRoute,
  friendsProfilePath,
} from './friends-profile-routes';

const FRIENDS_SHOWN = 5;

/** The first few friends by name, and the way to the rest. Nothing without any. */
export function FriendsSectionView(props: {
  readonly friends: readonly Friend[];
  readonly status?: ((friend: Friend) => JSX.Element) | undefined;
  readonly onOpen: (userId: string) => void;
  readonly onSeeAll: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.friends.length > 0}>
      <Section purpose="collection" testId="explore-friends">
        <Section purpose="collectionTitle">
          <Heading purpose="section">
            <Trans>Friends</Trans>
          </Heading>
          <Show when={props.friends.length > FRIENDS_SHOWN}>
            <Action
              scope="task"
              purpose="support"
              label={t`See all`}
              name={t`See all friends`}
              run={props.onSeeAll}
              dataSet={{ testid: 'explore-friends-all' }}
            />
          </Show>
        </Section>
        <Collection scope="sequence">
          <For
            each={props.friends.slice(0, FRIENDS_SHOWN)}
            keyed={(friend) => friend.userId}
          >
            {(friend) => (
              <FriendUserRow
                profile={friend()}
                subtitle={props.status?.(friend())}
                onPress={() => props.onOpen(friend().userId)}
                pressTestID={`explore-friend-${friend().userId}`}
              />
            )}
          </For>
        </Collection>
      </Section>
    </Show>
  );
}

/** {@link FriendsSectionView} with whoever is in a space first. */
export function FriendsSection(props: {
  readonly friends: readonly Friend[];
}): JSX.Element {
  const router = useRouter();
  const live = useLiveSpacesByPerson();
  const friends = createMemo(() =>
    liveFriendsFirst(props.friends, live.byPerson())
  );
  const rooms = usePlayingRooms(() => props.friends, live);
  const roomOf = createMemo(() => roomsByFriend(rooms()));
  return (
    <FriendsSectionView
      friends={friends()}
      status={(friend) => (
        <Show when={roomOf().get(friend.userId)}>
          {(entry) => (
            <FriendRoomStatusView
              room={entry().room}
              hosting={entry().hosting}
            />
          )}
        </Show>
      )}
      onOpen={(userId) => router.push(`/profile/user/${userId}`)}
      onSeeAll={() =>
        router.push(friendsProfilePath(FriendsProfileRoute.Friends))
      }
    />
  );
}
