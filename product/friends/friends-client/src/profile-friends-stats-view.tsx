import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FriendsCountPlaceholder } from './friends-count-placeholder';
import { useFriends } from './use-friends';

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
