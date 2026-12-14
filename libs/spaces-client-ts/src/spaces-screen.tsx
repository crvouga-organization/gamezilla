import { useOptionalClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { SpaceCardQuickActions } from '@pkgs/collab-ui-client-ts/space-directory';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { Creation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { LobbyRefusedChangeNotice } from './space-refused-change-notice';
import { openSpaceDetail } from './space-routes';
import type { SpacesFilter } from './spaces-lobby-view';
import { SpacesScreenView } from './spaces-screen-view';
import { useRequestStopSpace } from './stop-space-modal-provider';
import { useSpacesListReady } from './use-spaces-list-ready';
import { useSpacesLobby } from './use-spaces-lobby';
import { useStartSpace } from './use-start-space';
import { useStoppedSpaceIds } from './use-stopped-space-ids';

const RecommendedSpacesSection = deferredComponent(
  () => import('./recommended-spaces-section'),
  'RecommendedSpacesSection',
  { fallback: () => null }
);

const StoppedSpacesSection = deferredComponent(
  () => import('./stopped-spaces-section'),
  'StoppedSpacesSection',
  { fallback: () => null }
);

const RenameSpaceModal = deferredComponent(
  () => import('./rename-space-modal'),
  'RenameSpaceModal',
  { fallback: () => null }
);

function useOpenNewSpace(): Creation['operation'] {
  const router = useRouter();
  const startSpace = useStartSpace();
  return async () => {
    const result = await startSpace();
    if (result.kind === 'limited') return 'declined';
    openSpaceDetail(router, result.spaceId);
    return undefined;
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

/** `/`: wires `SpacesScreenView` to local data, creation and navigation. */
export function SpacesScreen(): JSX.Element {
  const router = useRouter();
  const startSpace = useOpenNewSpace();
  const listReady = useSpacesListReady();
  const lobby = useSpacesLobby();
  const stoppedIds = useStoppedSpaceIds();
  const { cardActions, renamingSpaceId, lastRenamingSpaceId, clearRenaming } =
    useSpacesCardActions();
  const [filter, setFilter] = createSignal<SpacesFilter>('active');
  return (
    <>
      <SpacesScreenView
        status={listReady() ? lobby.status() : 'loading'}
        hostedCount={lobby.hostedCount()}
        spaces={lobby.spaces()}
        filter={filter()}
        onFilterChange={setFilter}
        showDiscover
        stoppedCount={stoppedIds.spaceIds().length}
        stopped={
          filter() === 'stopped' ? (
            <StoppedSpacesSection
              onOpenSpace={(spaceId) => openSpaceDetail(router, spaceId)}
            />
          ) : undefined
        }
        notice={<LobbyRefusedChangeNotice />}
        recommended={
          filter() === 'discover' ? (
            <RecommendedSpacesSection
              onJoinSpace={(spaceId) => openSpaceDetail(router, spaceId)}
            />
          ) : undefined
        }
        onStartSpace={startSpace}
        onOpenSpace={(spaceId) => openSpaceDetail(router, spaceId)}
        cardActions={cardActions}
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
