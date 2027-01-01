import { useScreenActive } from '@platform/clock-client/display-refresh';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import { FriendsCountPlaceholder } from './friends-count-placeholder';
import { useFriends } from './use-friends';

const PROFILE_FRIEND_UPDATES_MS = 15_000;

function useProfileFriendUpdates(state: ReturnType<typeof useFriends>): void {
  const env = useOptionalClientEnv();
  if (!env?.serverDemand) return;
  const { lifecycle, timers } = env;
  const active = useScreenActive();
  const allowed = useCan(PERMISSION.friendsUse);
  const available = () => lifecycle.isForeground() && lifecycle.isOnline();
  const [awake, setAwake] = createSignal(available());
  onCleanup(lifecycle.subscribe(() => setAwake(available())));
  const [listening, setListening] = createSteadySignal(
    () =>
      active() &&
      awake() &&
      allowed() &&
      !state.isLoading() &&
      state.friends().length > 0
  );
  useLiveSocket('profile-friends', listening);
  createSteadyEffect(listening, (live) => {
    if (!live) return;
    const timer = timers.setTimeout(
      () => setListening(false),
      PROFILE_FRIEND_UPDATES_MS
    );
    return () => timers.clearTimeout(timer);
  });
}

/**
 * How many friends, as the number the profile's identity shows beside the
 * name ("Friends 11"): the friends sub owns the count, the profile its
 * place. Until this device has read its friends the number is unknown,
 * so it shows a placeholder rather than a wrong "0".
 */
export function ProfileFriendsCount(): JSX.Element {
  const friendsState = useFriends();
  useProfileFriendUpdates(friendsState);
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
