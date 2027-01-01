import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import { Trans } from '@platform/lingui-solid-client/macro';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useUnheardRefusals } from '@platform/sync-engine-client/use-unheard-refusals';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { Creation } from '@platform/ui-semantic-client/semantic-page';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useMyAccountId } from '@product/auth-client/use-current-user';
import type { SpaceCardQuickActions } from '@product/collab-ui-client/space-directory';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
import { PLAY_PATH } from '@product/quick-play-client/quick-play-kind';
import { isPresentSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import { RenameSpaceModal } from './deferred-space-overlays';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { LobbyAccountAction } from './lobby-account-action';
import { useSpaceOpenRoomEntries } from './space-open-rooms-store';
import { openSpaceDetail } from './space-routes';
import { preloadSpaceEntry } from './space-screen-module';
import type { SpacesFilter } from './spaces-lobby-view';
import { SpacesScreenView } from './spaces-screen-view';
import { useRequestStopSpace } from './stop-space-modal-provider';
import { useLobbyInvitations } from './use-lobby-invitations';
import { useSpaceLink } from './use-space-link';
import { useSpacesLobby } from './use-spaces-lobby';
import { useStartSpace } from './use-start-space';

const LobbyGames = deferredComponent(() => import('./lobby-games'), {
  fallback: () => (
    <Loading scope="page" caption={<Trans>Loading games…</Trans>} />
  ),
});

const RecommendedSpacesSection = deferredComponent(
  () => import('./recommended-spaces-section'),
  'RecommendedSpacesSection',
  { fallback: () => <Loading scope="page" /> }
);

const LobbyRefusedChangeNotice = deferredComponent(
  () => import('./space-refused-change-notice'),
  'LobbyRefusedChangeNotice',
  { fallback: () => null }
);

function useOpenNewSpace(): Creation['operation'] {
  const router = useRouter();
  const startSpace = useStartSpace();
  const waitForPaint = useWaitForPaint();
  return async () => {
    if (!(await waitForPaint())) return 'declined';
    void preloadSpaceEntry();
    const result = await startSpace();
    if (result.kind === 'limited') return 'declined';
    return () => openSpaceDetail(router, result.spaceId);
  };
}

function useSpacesCardActions() {
  const link = useSpaceLink();
  const requestStopSpace = useRequestStopSpace();
  const requestLeaveSpace = useRequestLeaveSpace();
  const [renamingSpaceId, setRenamingSpaceId] = createSignal<string | null>(
    null
  );
  const [lastRenamingSpaceId, setLastRenamingSpaceId] = createSignal('');
  const cardActions: SpaceCardQuickActions = {
    onStop: (spaceId) => requestStopSpace(spaceId),
    onLeave: (spaceId) => requestLeaveSpace(spaceId),
    onRename: (spaceId) => {
      setLastRenamingSpaceId(spaceId);
      setRenamingSpaceId(spaceId);
    },
    prepareCopyLink: (spaceId) => link.prepare(spaceId, 'copy-link'),
    onCopyLink: (spaceId) => link.copy(spaceId, 'copy-link'),
  };
  return {
    cardActions,
    renamingSpaceId,
    lastRenamingSpaceId,
    clearRenaming: () => setRenamingSpaceId(null),
  };
}

function DiscoverTabContent(props: {
  readonly joinSpace: (spaceId: string) => void;
}): JSX.Element {
  return <RecommendedSpacesSection onJoinSpace={props.joinSpace} />;
}

function DeferredLobby(props: {
  readonly children: () => JSX.Element;
}): JSX.Element {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (!frame?.synchronizedWithPaint || timers === undefined) {
    return props.children();
  }
  const [ready, setReady] = createSignal(false);
  const stop = afterPaint(frame, timers, () => setReady(true));
  onCleanup(stop);
  return <Show when={ready()}>{props.children()}</Show>;
}

function LobbyNotice(): JSX.Element {
  const unheard = useUnheardRefusals();
  return (
    <Show when={unheard.refusals().length > 0}>
      <LobbyRefusedChangeNotice />
    </Show>
  );
}

function useLobbyView() {
  const active = useScreenActive();
  const [filter, setFilter] = createSignal<SpacesFilter>('active');
  const hasAccount = useCan(PERMISSION.friendsUse);
  const accountId = useMyAccountId();
  const showingSpaces = () => active() && filter() === 'active';
  const waitingForInvitations = useLobbyInvitations(showingSpaces, () =>
    hasAccount() ? accountId() : null
  );
  const lobby = useSpacesLobby();
  const openRooms = useSpaceOpenRoomEntries();
  const visitingAnotherHost = () => {
    if (lobby.spaces().some((space) => space.active && !space.hostedByViewer))
      return true;
    for (const entry of openRooms().values()) {
      if (
        entry.admitted &&
        entry.isCurrent() &&
        !isPresentSpaceClient(entry.clientId)
      )
        return true;
    }
    return false;
  };
  useLiveSocket(
    'shared-space',
    () => showingSpaces() && (waitingForInvitations() || visitingAnotherHost())
  );
  return { active, filter, setFilter, lobby };
}

/** `/`: wires `SpacesScreenView` to local data, creation and navigation. */
export function SpacesScreen(): JSX.Element {
  const { active, filter, setFilter, lobby } = useLobbyView();
  const router = useRouter();
  const startSpace = useOpenNewSpace();
  const listReady = useSyncEngine().paintReady;
  const games = useQuickPlayGames();
  const renderGames = () => <LobbyGames games={games()} />;
  const { cardActions, renamingSpaceId, lastRenamingSpaceId, clearRenaming } =
    useSpacesCardActions();
  const openSpace = (spaceId: string): void => {
    void preloadSpaceEntry();
    openSpaceDetail(router, spaceId);
  };
  const playNow = (): void => {
    void preloadSpaceEntry();
    router.push(PLAY_PATH);
  };
  return (
    <>
      <SpacesScreenView
        status={listReady() ? lobby.status() : 'loading'}
        hostedCount={lobby.hostedCount()}
        spaces={lobby.spaces()}
        filter={filter()}
        onFilterChange={setFilter}
        renderGames={games().length > 0 ? renderGames : undefined}
        accountAction={
          filter() === 'active' ? (
            <LobbyAccountAction
              keepsRoom={
                lobby.spaces().length === 0 && lobby.hostedCount() === 0
              }
            />
          ) : undefined
        }
        showDiscover
        notice={<LobbyNotice />}
        recommended={
          filter() === 'discover' ? (
            <DiscoverTabContent joinSpace={openSpace} />
          ) : undefined
        }
        onStartSpace={startSpace}
        onOpenSpace={openSpace}
        onPlayNow={playNow}
        cardActions={active() ? cardActions : undefined}
        wrapLobby={(render) => <DeferredLobby>{render}</DeferredLobby>}
      />
      <Show when={lastRenamingSpaceId() !== ''}>
        <RenameSpaceModal
          spaceId={lastRenamingSpaceId()}
          visible={renamingSpaceId() !== null}
          onClose={clearRenaming}
        />
      </Show>
    </>
  );
}
