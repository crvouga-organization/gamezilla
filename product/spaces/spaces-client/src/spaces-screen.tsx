import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import { useUnheardRefusals } from '@platform/sync-engine-client/use-unheard-refusals';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { Creation } from '@platform/ui-semantic-client/semantic-page';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { SpaceCardQuickActions } from '@product/collab-ui-client/space-directory';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import { RenameSpaceModal } from './deferred-space-overlays';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { LobbyAccountAction } from './lobby-account-action';
import { openSpaceDetail } from './space-routes';
import { preloadSpaceEntry } from './space-screen-module';
import type { SpacesFilter } from './spaces-lobby-view';
import { SpacesScreenView } from './spaces-screen-view';
import { useRequestStopSpace } from './stop-space-modal-provider';
import { useSpacesListReady } from './use-spaces-list-ready';
import { useSpacesLobby } from './use-spaces-lobby';
import { useStartSpace } from './use-start-space';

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

function useOpenNewSpace() {
  const router = useRouter();
  const startSpace = useStartSpace();
  const waitForPaint = useWaitForPaint();
  const [opening, setOpening] = createSignal(false);
  const open = (spaceId: string): void => {
    openSpaceDetail(router, spaceId);
    void waitForPaint().then(() => setOpening(false));
  };
  const start: Creation['operation'] = async () => {
    if (!(await waitForPaint())) return 'declined';
    void preloadSpaceEntry();
    setOpening(true);
    let started: string | undefined;
    try {
      const result = await startSpace();
      if (result.kind === 'created') started = result.spaceId;
    } finally {
      if (started === undefined) setOpening(false);
    }
    if (started === undefined) return 'declined';
    const spaceId = started;
    return () => open(spaceId);
  };
  return { start, opening };
}

function spaceShareUrl(origin: string | undefined, spaceId: string): string {
  if (origin !== undefined && origin.length > 0) {
    return `${origin}/space/${spaceId}`;
  }
  return `/space/${spaceId}`;
}

function useSpacesCardActions() {
  const env = useOptionalClientEnv();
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
    onCopyLink: async (spaceId) => {
      await env?.clipboard.writeText(spaceShareUrl(env.origin(), spaceId));
    },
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

/** `/`: wires `SpacesScreenView` to local data, creation and navigation. */
export function SpacesScreen(): JSX.Element {
  const router = useRouter();
  const newSpace = useOpenNewSpace();
  const listReady = useSpacesListReady();
  const lobby = useSpacesLobby(newSpace.opening);
  const { cardActions, renamingSpaceId, lastRenamingSpaceId, clearRenaming } =
    useSpacesCardActions();
  const [filter, setFilter] = createSignal<SpacesFilter>('active');
  const openSpace = (spaceId: string): void => {
    void preloadSpaceEntry();
    openSpaceDetail(router, spaceId);
  };
  return (
    <>
      <SpacesScreenView
        status={listReady() ? lobby.status() : 'loading'}
        hostedCount={lobby.hostedCount()}
        spaces={lobby.spaces()}
        filter={filter()}
        onFilterChange={setFilter}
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
        onStartSpace={newSpace.start}
        onOpenSpace={openSpace}
        cardActions={cardActions}
        wrapLobby={(renderLobby) => (
          <DeferredLobby>{renderLobby}</DeferredLobby>
        )}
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
