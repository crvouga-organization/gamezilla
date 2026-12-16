import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useSyncedProfiles } from '@libs/profile-client-ts/use-synced-profiles';
import type { SpaceJoinSnapshot } from '@libs/spaces-shared-ts/resolve-space-join-snapshot';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useMutationFeedback } from '@pkgs/sync-engine-client-ts/use-mutation-feedback';
import { useReturn } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import type { SpaceJoinStatus } from './space-join-screen-view';
import { SpaceJoinScreenView } from './space-join-screen-view';
import { SpaceProbe } from './space-probe';
import { useCheckConnection } from './use-check-connection';
import { useJoinSpace } from './use-join-space';
import { useSpaceCan } from './use-space-can';
import { useSpaceCardData } from './use-space-card-data';
import { useKnownSpaceTitle } from './use-space-display-title';
import { useSpaceHostConnection } from './use-space-host-connection';
import { useSpaceHostUsername } from './use-space-host-username';
import { useSpaceJoinSnapshot } from './use-space-join-snapshot';

export type SpaceJoinPromptProps = {
  spaceId: string;
  /** The server has answered for this link (see `useSpaceByLink`). */
  linkAnswered: boolean;
};

const SpaceStoppedScreen = deferredComponent(
  () => import('./space-stopped-screen'),
  'SpaceStoppedScreen',
  { fallback: () => null }
);

function useJoinAction(spaceId: () => string, onOffline: () => void) {
  const { t } = useLingui();
  const joinSpace = useJoinSpace();
  const checkConnection = useCheckConnection();
  const persisted = useMutationFeedback('joinSpace', () => ({
    spaceId: spaceId(),
  }));
  return {
    pending: () => persisted()?.status === 'pending',
    join: async (): Promise<void> => {
      if (persisted()?.status !== 'pending' && !(await checkConnection())) {
        onOffline();
        throw new Error(t`Joining someone else's space needs a connection.`);
      }
      await joinSpace(spaceId());
    },
  };
}

function useRetryConnection(): () => Promise<void> {
  const { t } = useLingui();
  const checkConnection = useCheckConnection();
  return async () => {
    if (!(await checkConnection()))
      throw new Error(t`Connect to join this space.`);
  };
}

function joinScreenStatus(snapshot: SpaceJoinSnapshot): SpaceJoinStatus | null {
  return snapshot.status === 'stopped' ? null : snapshot.status;
}

function useSpaceInvitation(
  spaceId: () => string,
  connection: ReturnType<typeof useSpaceHostConnection>
) {
  const space = useSpaceCardData(spaceId);
  const engine = useSyncEngine();
  const hostAnswered = useSyncedProfiles(() => {
    const host = space().host;
    return host === null ? [] : [host.id];
  });
  const syncedHost = useSpaceHostUsername(() =>
    hostAnswered() && space().hostUsername === null ? spaceId() : ''
  );
  return () => {
    const card = space();
    if (card.loading) return null;
    if (
      card.host !== null &&
      card.hostUsername === null &&
      connection() === 'ready' &&
      engine.status().lastError === null &&
      (!hostAnswered() ||
        syncedHost.isLoading() ||
        syncedHost.username() !== null)
    )
      return null;
    return card;
  };
}

/** `/space/:id` for a space the viewer is not in: wires `SpaceJoinScreenView`. */
export function SpaceJoinPrompt(props: SpaceJoinPromptProps): JSX.Element {
  const leave = useReturn('/');
  const snapshot = useSpaceJoinSnapshot(
    () => props.spaceId,
    () => props.linkAnswered
  );
  const [joinOffline, setJoinOffline] = createSignal(false);
  const connection = useSpaceHostConnection();
  const invitation = useSpaceInvitation(() => props.spaceId, connection);
  const title = useKnownSpaceTitle(() => props.spaceId);
  const retry = useRetryConnection();
  const canLeave = useSpaceCan(() => props.spaceId, PERMISSION.spacesLeave);
  const requestLeave = useRequestLeaveSpace();
  const join = useJoinAction(
    () => props.spaceId,
    () => setJoinOffline(true)
  );

  return (
    <Show
      when={joinScreenStatus(snapshot())}
      fallback={<SpaceStoppedScreen spaceId={props.spaceId} />}
    >
      {(status) => (
        <>
          <SpaceProbe testId="space-join-snapshot">
            {JSON.stringify(snapshot())}
          </SpaceProbe>
          <SpaceJoinScreenView
            title={title()}
            status={status()}
            connection={connection()}
            needsConnection={joinOffline() || connection() === 'offline'}
            space={invitation()}
            canLeave={canLeave()}
            joinPending={join.pending()}
            joinDisabled={props.spaceId.length === 0}
            onJoin={join.join}
            onLeave={() => requestLeave(props.spaceId)}
            onBackToSpaces={leave}
            onRetry={retry}
          />
        </>
      )}
    </Show>
  );
}
