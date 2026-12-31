import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useFeedback } from '@platform/ui-semantic-client/semantic-status';
import type { Friend } from '@product/friends-shared/friends-types';
import type { FriendLiveSpace } from '@product/spaces-client/use-friend-live-space';
import { type Accessor, createMemo } from 'solid-js';
import {
  type FriendPresence,
  friendPresence,
  type PresenceReading,
  watchFriendPresence,
} from './watch-friend-presence';

export function useFriendPresenceCues(input: {
  readonly connected: Accessor<boolean>;
  readonly presence: Accessor<FriendPresence | undefined>;
}): void {
  const cue = useFeedback();
  let known: FriendPresence | undefined;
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

export function useFriendsListPresenceCues(input: {
  readonly friends: Accessor<readonly Friend[]>;
  readonly live: Accessor<ReadonlyMap<string, FriendLiveSpace>>;
  readonly isLoading: Accessor<boolean>;
}): void {
  const { status } = useSyncEngine();
  const friendIds = createMemo(() =>
    input.friends().map((friend) => friend.userId)
  );
  const presence = createMemo(() =>
    input.isLoading() ? undefined : friendPresence(friendIds(), input.live())
  );
  useFriendPresenceCues({
    connected: () => status().connection === 'connected' && status().hasSynced,
    presence,
  });
}
