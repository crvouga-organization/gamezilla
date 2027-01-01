import { useTimers } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useLiveSocket } from '@product/app-env-client/server-need';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { spaceDoor } from '@product/space-doorbell-client/space-doorbell';
import { useLookAgain } from '@product/space-doorbell-client/use-look-again';
import type { SpaceJoinSnapshot } from '@product/spaces-shared/resolve-space-join-snapshot';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import type { SpaceJoinStatus } from './space-join-screen-view';
import { SpaceJoinScreenView } from './space-join-screen-view';
import { SpaceProbe } from './space-probe';
import { leaveForSpaces } from './space-routes';
import { SpaceStoppedScreen } from './space-stopped-screen';
import { useCheckConnection } from './use-check-connection';
import { useConfirmedHostAbsence } from './use-confirmed-host-absence';
import { useJoinSpace } from './use-join-space';
import { useSpaceCan } from './use-space-can';
import { useSpaceCardData } from './use-space-card-data';
import { useKnownSpaceTitle } from './use-space-display-title';
import { useSpaceHostConnection } from './use-space-host-connection';
import { useSpaceJoinSnapshot } from './use-space-join-snapshot';

export type SpaceJoinPromptProps = {
  spaceId: string;
  /** The server has answered for this link (see `useSpaceByLink`). */
  linkAnswered: boolean;
  askLinkAgain: () => void;
};

const ANSWER_EXPECTED_WITHIN_MS = 5_000;

export function useJoinAction(spaceId: () => string, onOffline: () => void) {
  const { t } = useLingui();
  const joinSpace = useJoinSpace();
  const checkConnection = useCheckConnection();
  const timers = useTimers();
  const persisted = useMutationFeedback('joinSpace', () => ({
    spaceId: spaceId(),
  }));
  const [asking, setAsking] = createSignal<string | null>(null);
  const unanswered = () => persisted()?.status === 'pending';
  const ask = async (id: string): Promise<'handled' | undefined> => {
    const overdue = Promise.withResolvers<'handled'>();
    const timer = timers.setTimeout(() => {
      setAsking(null);
      overdue.resolve('handled');
    }, ANSWER_EXPECTED_WITHIN_MS);
    setAsking(id);
    try {
      return await Promise.race([
        joinSpace(id).then(() => undefined),
        overdue.promise,
      ]);
    } finally {
      timers.clearTimeout(timer);
    }
  };
  return {
    pending: () => unanswered() && asking() !== spaceId(),
    join: async (): Promise<'handled' | undefined> => {
      if (unanswered()) {
        await joinSpace(spaceId());
        return undefined;
      }
      if (!(await checkConnection())) {
        onOffline();
        throw explained(t`Joining someone else's space needs a connection.`);
      }
      return ask(spaceId());
    },
  };
}

function useRetryConnection(): () => Promise<void> {
  const { t } = useLingui();
  const checkConnection = useCheckConnection();
  return async () => {
    if (!(await checkConnection()))
      throw explained(t`Connect to join this space.`);
  };
}

function joinScreenStatus(snapshot: SpaceJoinSnapshot): SpaceJoinStatus | null {
  return snapshot.status === 'stopped' ? null : snapshot.status;
}

export function useSpaceInvitation(
  spaceId: () => string,
  connection: ReturnType<typeof useSpaceHostConnection>
) {
  const space = useSpaceCardData(spaceId);
  const engine = useSyncEngine();
  const hostAnswered = useSyncedProfiles(() => {
    const host = space().host;
    return host === null ? [] : [host.id];
  });
  const missingIdentity = () => {
    const card = space();
    return (
      (connection() === 'ready' || connection() === 'loading') &&
      engine.status().lastError === null &&
      (card.host === null ||
        card.hostUsername === null ||
        card.host.name.trim() === '' ||
        !hostAnswered())
    );
  };
  const allowGuest = useConfirmedHostAbsence(missingIdentity);
  return createMemo<SpaceCardData | null>((shown) => {
    const card = space();
    if (!card.loading && (!missingIdentity() || allowGuest())) return card;
    return shown?.spaceId === card.spaceId ? shown : null;
  });
}

/** `/space/:id` for a space the viewer is not in: wires `SpaceJoinScreenView`. */
export function SpaceJoinPrompt(props: SpaceJoinPromptProps): JSX.Element {
  const solo = useOptionalLocalSoloSpaces();
  const visiting = () =>
    solo === null || (solo.ready() && !solo.isLocal(props.spaceId));
  useLiveSocket('space-join', visiting);
  const router = useRouter();
  const snapshot = useSpaceJoinSnapshot(
    () => props.spaceId,
    () => props.linkAnswered
  );
  const doorbells = useOptionalClientEnv()?.doorbells;
  useLookAgain(() => visiting() && snapshot().status === 'missing', {
    ring: () => {
      void doorbells?.ring(spaceDoor(props.spaceId)).catch(() => undefined);
    },
    look: () => props.askLinkAgain(),
  });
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
            onBackToSpaces={() => leaveForSpaces(router)}
            onRetry={retry}
          />
        </>
      )}
    </Show>
  );
}
