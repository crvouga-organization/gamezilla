import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { type Accessor, createMemo } from 'solid-js';

// A visit can pass straight through the lobby to a game or a new local space.
const LOBBY_SETTLE_MS = 300;

function useMissingInvitedSpace(
  viewer: Accessor<string | null>
): Accessor<boolean> {
  const missing = createMemo(() => {
    const id = viewer();
    if (!id) return undefined;
    return createQuery(
      () => sql<{ space_id: string }>`
      SELECT u.space_id FROM spaces_users AS u
      WHERE u.user_id = ${id} AND u.joined = ${false} AND u.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM spaces AS s WHERE s.id = u.space_id)
      LIMIT 1
    `
    );
  });
  return () => (missing()?.rows().length ?? 0) > 0;
}

/** An invitation from a nonfriend has no inbox notice. Check once per lobby visit. */
export function useLobbyInvitations(
  accountInLobby: Accessor<string | null>
): void {
  const sync = useSyncEngine();
  const timers = useTimers();
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  const viewer = createMemo(() =>
    available() && sync.paintReady() ? accountInLobby() : null
  );
  const missing = useMissingInvitedSpace(viewer);
  // These session queries already have owners. Only request a fresh answer.
  const refresh = (name: 'mySpaceUsers' | 'mySpaces') =>
    sync.subscribeQuery(name, {}, { asksAgain: true }).unsubscribe();
  createSteadyEffect(viewer, (id) => {
    if (!id) return;
    const task = timers.setTimeout(
      () => refresh('mySpaceUsers'),
      LOBBY_SETTLE_MS
    );
    return () => timers.clearTimeout(task);
  });
  createSteadyEffect(missing, (needed) => {
    if (needed) refresh('mySpaces');
  });
}
