import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Entry } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { People } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { FriendsCountPlaceholder } from './friends-count-placeholder';
import { FriendsProfileRoute } from './friends-profile-routes';
import { useFriends } from './use-friends';
import { useFriendsProfileNavigation } from './use-friends-profile-chrome';

/**
 * How many friends, as the number the profile's identity shows beside the
 * name ("Friends 11"): the friends sub owns the count, the profile its
 * place. Until this device has read its friends the number is unknown,
 * so it shows a placeholder rather than a wrong "0".
 */
export function ProfileFriendsCount(): JSX.Element {
  const friendsState = useFriends();
  return (
    <Show
      when={!friendsState.isLoading()}
      fallback={<FriendsCountPlaceholder />}
    >
      <Phrase purpose="value" testId={Handles.profileFriendsCount}>
        {String(friendsState.friends().length)}
      </Phrase>
    </Show>
  );
}

/**
 * The friends panel's way to the list: their first few faces at its end,
 * so the row reads as people. The count itself is the identity's fact, so
 * the row never says it twice.
 */
export function ProfileFriendsStats(): JSX.Element {
  const navigate = useFriendsProfileNavigation();
  const friendsState = useFriends();

  return (
    <Entry
      behavior="open"
      identity={<Subject subject="friends" />}
      title={<Trans>All friends</Trans>}
      valueKind="pending"
      value={
        <Show when={friendsState.friends().length > 0}>
          <People
            audience="friends"
            people={friendsState.friends()}
            member={(friend, purpose) => (
              <FriendProfileAvatar profile={friend} purpose={purpose} />
            )}
          />
        </Show>
      }
      run={() => navigate(FriendsProfileRoute.Friends)}
      dataSet={{ testid: Handles.profileFriendsStats }}
    />
  );
}
