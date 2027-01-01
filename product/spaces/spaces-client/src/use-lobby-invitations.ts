import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { friendIdsForMemberSql } from '@product/spaces-shared/actor-visible-spaces-sql';
import { type Accessor, createMemo } from 'solid-js';

const LOBBY_SETTLE_MS = 300;

// Memberships can arrive before the space, both for invitations and for
// spaces a friend hosts or has joined.
function useMissingLobbySpace(
  viewer: Accessor<string | null>
): Accessor<boolean> {
  const missing = createMemo(() => {
    const id = viewer();
    if (!id) return undefined;
    const query = createQuery(
      () => sql<{ space_id: string }>`
      SELECT u.space_id FROM spaces_users AS u
      WHERE u.deleted_at IS NULL
        AND (
          (u.user_id = ${id} AND u.joined = ${false})
          OR (u.joined = ${true} AND u.user_id IN (${friendIdsForMemberSql(id)}))
        )
        AND NOT EXISTS (SELECT 1 FROM spaces AS s WHERE s.id = u.space_id)
      ORDER BY u.space_id LIMIT 1
    `
    );
    return () => !query.isLoading() && query.rows().length > 0;
  });
  return () => missing()?.() ?? false;
}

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
  const missing = useMissingLobbySpace(viewer);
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
