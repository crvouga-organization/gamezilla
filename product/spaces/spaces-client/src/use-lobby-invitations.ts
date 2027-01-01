import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { friendIdsForMemberSql } from '@product/spaces-shared/actor-visible-spaces-sql';
import { type Accessor, createMemo } from 'solid-js';

const LOBBY_SETTLE_MS = 300;
const INVITATION_LISTEN_MS = 15_000;

type InvitationPhase = 'idle' | 'checking' | 'listening';

function useInvitationWindow(viewer: Accessor<string | null>) {
  const timers = useTimers();
  const [phase, setPhase] = createSteadySignal(
    viewer,
    (): InvitationPhase => 'idle'
  );
  createSteadyEffect(phase, (current) => {
    if (current === 'idle') return;
    const checking = current === 'checking';
    const task = timers.setTimeout(
      () => setPhase(checking ? 'listening' : 'idle'),
      checking ? LOBBY_SETTLE_MS : INVITATION_LISTEN_MS
    );
    return () => timers.clearTimeout(task);
  });
  return {
    check: () => setPhase('checking'),
    found: () => {
      setPhase((current) => (current === 'checking' ? 'idle' : current));
    },
    listening: () => phase() === 'listening',
  };
}

function useMissingLobbySpace(
  viewer: Accessor<string | null>
): Accessor<boolean> {
  const missing = createMemo(() => {
    const id = viewer();
    if (!id) return undefined;
    const query = createQuery(
      () => sql<{ missing: number }>`
      SELECT 1 AS missing WHERE EXISTS (
        SELECT 1 FROM spaces_users AS u
        WHERE u.deleted_at IS NULL
          AND (
            (u.user_id = ${id} AND u.joined = ${false})
            OR (u.joined = ${true} AND u.user_id IN (${friendIdsForMemberSql(id)}))
          )
          AND NOT EXISTS (SELECT 1 FROM spaces AS s WHERE s.id = u.space_id)
      )
    `
    );
    return () => !query.isLoading() && query.rows().length > 0;
  });
  return () => missing()?.() ?? false;
}

export function useLobbyInvitations(
  showing: Accessor<boolean>,
  account: Accessor<string | null>
): Accessor<boolean> {
  const sync = useSyncEngine();
  const timers = useTimers();
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  const viewer = createMemo(() =>
    showing() && available() && sync.paintReady() ? account() : null
  );
  const incoming = useInvitationWindow(viewer);
  const missing = useMissingLobbySpace(viewer);
  const refresh = (name: 'mySpaceUsers' | 'mySpaces') =>
    sync.subscribeQuery(name, {}, { asksAgain: true }).unsubscribe();
  createSteadyEffect(
    () => ({ showing: showing(), id: viewer() }),
    ({ id }, previous) => {
      if (!id) return;
      const task = timers.setTimeout(() => {
        if (previous?.showing === false) incoming.check();
        refresh('mySpaceUsers');
      }, LOBBY_SETTLE_MS);
      return () => timers.clearTimeout(task);
    }
  );
  createSteadyEffect(missing, (needed) => {
    if (!needed) return;
    incoming.found();
    refresh('mySpaces');
  });
  return incoming.listening;
}
