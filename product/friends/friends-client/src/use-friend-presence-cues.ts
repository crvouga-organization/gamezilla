import { useScreenActive } from '@platform/clock-client/display-refresh';
import { useClockContext } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useFeedback } from '@platform/ui-semantic-client/semantic-status';
import type { Friend } from '@product/friends-shared/friends-types';
import type { LiveSpacesByPerson } from '@product/spaces-client/use-live-spaces-by-person';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import {
  type FriendPresence,
  friendPresence,
  type PresenceReading,
  type PresenceWatch,
  watchFriendPresence,
} from './watch-friend-presence';

export function useFriendPresenceCues(input: {
  readonly connected: Accessor<boolean>;
  readonly presence: Accessor<FriendPresence | undefined>;
}): void {
  const cue = useFeedback();
  let known: PresenceWatch['known'];
  createSteadyEffect(
    (): PresenceReading => ({
      connected: input.connected(),
      presence: input.presence(),
    }),
    (reading) => {
      const watch = watchFriendPresence(known, reading);
      known = watch.known;
      if (watch.change !== null)
        cue(watch.change === 'online' ? 'available' : 'unavailable');
    }
  );
}

function usePresenceStart(): Accessor<number | undefined> {
  const active = useScreenActive();
  const { clock, visibility } = useClockContext();
  const [visible, setVisible] = createSignal(visibility?.isVisible() ?? true);
  if (visibility)
    onCleanup(visibility.subscribe(() => setVisible(visibility.isVisible())));
  const { status } = useSyncEngine();
  return createMemo<number | undefined>((openedAt) => {
    if (!active() || !visible()) return undefined;
    const sync = status();
    if (!sync.online || sync.connection !== 'connected' || !sync.hasSynced)
      return undefined;
    return openedAt ?? clock.now() + sync.serverAheadMs;
  });
}

export function useFriendsListPresenceCues(input: {
  readonly friends: Accessor<readonly Friend[]>;
  readonly live: LiveSpacesByPerson['byPerson'];
  readonly isLoading: Accessor<boolean>;
}): void {
  const openedAt = usePresenceStart();
  const friendIds = createMemo(() =>
    input.friends().map((friend) => friend.userId)
  );
  const presence = createMemo(() => {
    const start = openedAt();
    if (start === undefined || input.isLoading()) return undefined;
    return friendPresence(friendIds(), input.live(), start);
  });
  useFriendPresenceCues({
    connected: () => openedAt() !== undefined,
    presence,
  });
}
