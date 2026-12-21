import { useOptionalClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import type { SpaceCardQuickActions } from '@pkgs/collab-ui-client-ts/space-directory';
import { useUnheardRefusals } from '@pkgs/sync-engine-client-ts/use-unheard-refusals';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { Creation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import { RenameSpaceModal } from './deferred-space-overlays';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { LobbyAccountAction } from './lobby-account-action';
import { preloadSpaceRoomComposer } from './space-room-composer';
import { openSpaceDetail } from './space-routes';
import { SPACE_SCREEN } from './space-screen-module';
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

const StoppedSpacesSection = deferredComponent(
  () => import('./stopped-spaces-section'),
  'StoppedSpacesSection',
  { fallback: () => <Loading scope="page" /> }
);

const LobbyRefusedChangeNotice = deferredComponent(
  () => import('./space-refused-change-notice'),
  'LobbyRefusedChangeNotice',
  { fallback: () => null }
);

function preloadSpaceEntry(): void {
  void SPACE_SCREEN.load();
  void preloadSpaceRoomComposer();
}

function useOpenNewSpace(): Creation['operation'] {
  const router = useRouter();
  const startSpace = useStartSpace();
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const waiting = new Set<() => void>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    for (const cancel of waiting) cancel();
    waiting.clear();
  });
  const waitForPaint = (): Promise<boolean> => {
    if (!frame?.synchronizedWithPaint || timers === undefined)
      return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const stop = afterPaint(frame, timers, () => {
        waiting.delete(cancel);
        resolve(!disposed);
      });
      const cancel = () => {
        stop();
        resolve(false);
      };
      waiting.add(cancel);
    });
  };
  return async () => {
    if (!(await waitForPaint())) return 'declined';
    preloadSpaceEntry();
    const result = await startSpace();
    if (result.kind === 'limited') return 'declined';
    return () => openSpaceDetail(router, result.spaceId);
  };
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

function StoppedTabContent(props: {
  readonly openSpace: (spaceId: string) => void;
}): JSX.Element {
  return <StoppedSpacesSection onOpenSpace={props.openSpace} />;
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

/** `/`: wires `SpacesScreenView` to local data, creation and navigation. */
export function SpacesScreen(): JSX.Element {
  const router = useRouter();
  const startSpace = useOpenNewSpace();
  const listReady = useSpacesListReady();
  const lobby = useSpacesLobby();
  const unheard = useUnheardRefusals();
  const { cardActions, renamingSpaceId, lastRenamingSpaceId, clearRenaming } =
    useSpacesCardActions();
  const [filter, setFilter] = createSignal<SpacesFilter>('active');
  const openSpace = (spaceId: string): void => {
    preloadSpaceEntry();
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
          filter() === 'active' ? <LobbyAccountAction /> : undefined
        }
        showDiscover
        showStopped
        stopped={
          filter() === 'stopped' ? (
            <StoppedTabContent openSpace={openSpace} />
          ) : undefined
        }
        notice={
          <Show when={unheard.refusals().length > 0}>
            <LobbyRefusedChangeNotice />
          </Show>
        }
        recommended={
          filter() === 'discover' ? (
            <DiscoverTabContent joinSpace={openSpace} />
          ) : undefined
        }
        onStartSpace={startSpace}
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
