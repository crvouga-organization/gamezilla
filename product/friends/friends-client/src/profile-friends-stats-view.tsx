import { useScreenActive } from '@platform/clock-client/display-refresh';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useMyId } from '@product/auth-client/use-current-user';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { FriendsCountPlaceholder } from './friends-count-placeholder';
import { useFriends } from './use-friends';

const PROFILE_FRIEND_UPDATES_MS = 15_000;

function useIncomingBlockOnEntry(
  viewer: Accessor<string | null>,
  hasFriends: Accessor<boolean>
) {
  const block = createMemo(() => {
    const id = viewer();
    if (!id || untrack(hasFriends)) return;
    const incoming = createQuery(
      () => sql<{ blocked: number }>`
        SELECT 1 AS blocked WHERE EXISTS (
          SELECT 1 FROM friends_blocks
          WHERE blocked_id = ${id} AND deleted_at IS NULL
        )
      `
    );
    return () => !incoming.isLoading() && incoming.rows().length > 0;
  });
  return () => block()?.() ?? false;
}

function useProfileFriendUpdates(state: ReturnType<typeof useFriends>): void {
  const env = useOptionalClientEnv();
  if (!env?.serverDemand) return;
  const { lifecycle, timers } = env;
  const active = useScreenActive();
  const allowed = useCan(PERMISSION.friendsUse);
  const myId = useMyId();
  const available = () => lifecycle.isForeground() && lifecycle.isOnline();
  const [awake, setAwake] = createSignal(available());
  onCleanup(lifecycle.subscribe(() => setAwake(available())));
  const [viewer, endVisit] = createSteadySignal(() =>
    active() && awake() && allowed() && !state.isLoading() ? myId() : null
  );
  const hasFriends = () => state.friends().length > 0;
  const blocked = useIncomingBlockOnEntry(viewer, hasFriends);
  useLiveSocket(
    'profile-friends',
    () => !!viewer() && (hasFriends() || blocked())
  );
  createSteadyEffect(viewer, (id) => {
    if (!id) return;
    const timer = timers.setTimeout(
      () => endVisit(null),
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
