import { isViewingSpaceClient } from '@libs/spaces-device-shared-ts/space-presence-client-id';
import { NoteActivity } from '@libs/spaces-shared-ts/space-activity';
import type { SpaceFeedItem } from '@libs/spaces-shared-ts/space-feed';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { DecisionSubject } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import {
  SPACE_SETTINGS_HOME,
  type SpaceManagementPage,
  useSpaceManagement,
} from './space-management-context';
import type { SpacePerson } from './space-person-view';
import { useSpaceRoomClientId } from './space-room-context';
import type { SpaceFeedLine } from './use-space-feed-words';
import { useSpaceRoomDispatch } from './use-space-room-selector';

const RemoveSpacePersonModal = deferredComponent(
  () => import('./remove-space-person-modal'),
  'RemoveSpacePersonModal',
  { fallback: () => null }
);

const RenameSpaceModal = deferredComponent(
  () => import('./rename-space-modal'),
  'RenameSpaceModal',
  { fallback: () => null }
);

const SpaceActivitySheet = deferredComponent(
  () => import('./space-activity-sheet'),
  'SpaceActivitySheet',
  { fallback: () => null }
);

const SpaceManagement = deferredComponent(
  () => import('./space-management'),
  'SpaceManagement',
  { fallback: () => null }
);

export function useSpaceOverlays() {
  const clock = useClock();
  const [page, navigate] = useSpaceManagement();
  const dispatch = useSpaceRoomDispatch();
  const clientId = useSpaceRoomClientId();
  const [removing, setRemoving] = createSignal<SpacePerson | null>(null);
  function openMembers(): void {
    const id = clientId();
    if (id !== null && isViewingSpaceClient(id)) {
      dispatch(NoteActivity({ clientId: id, at: clock.now() }));
    }
    navigate({ area: 'people', tab: 'people' });
  }
  const [activityOpen, setActivityOpen] = createSignal(false);
  return {
    page,
    navigate,
    activityOpen,
    openActivity: () => setActivityOpen(true),
    closeActivity: () => setActivityOpen(false),
    openMembers,
    removing,
    setRemoving,
    openSharing: openMembers,
    openSettings: (canManage: boolean) =>
      navigate(SPACE_SETTINGS_HOME[canManage ? 'manager' : 'member']),
  };
}

export type SpaceOverlays = ReturnType<typeof useSpaceOverlays>;

function shownPage(
  current: SpaceManagementPage | null,
  canManage: boolean
): SpaceManagementPage | null {
  if (current?.area !== 'settings' || current.tab !== 'general') return current;
  return canManage ? current : SPACE_SETTINGS_HOME.member;
}

function useCloseOnHandoff(overlays: SpaceOverlays, closeRename: () => void) {
  const session = useSpaceSessionStatus();
  createEffect(
    () => session?.following,
    (following) => {
      if (!following) return;
      overlays.navigate(null);
      overlays.setRemoving(null);
      closeRename();
    }
  );
}

type SpaceScreenOverlaysProps = {
  readonly spaceId: string;
  readonly spaceName: string;
  readonly canManage: boolean;
  readonly canRename: boolean;
  readonly overlays: SpaceOverlays;
  readonly feed: {
    readonly items: () => readonly SpaceFeedItem[];
    readonly describe: (item: SpaceFeedItem) => SpaceFeedLine;
  };
};

export function SpaceScreenOverlays(
  props: SpaceScreenOverlaysProps
): JSX.Element {
  const session = useSpaceSessionStatus();
  const [renaming, setRenaming] = createSignal(false);
  useCloseOnHandoff(props.overlays, () => setRenaming(false));
  const canManage = () => props.canManage && !session?.following;
  const canRename = () => props.canRename && !session?.following;
  const page = () => shownPage(props.overlays.page(), canManage());
  const renameSpaceId = createMemo(() =>
    renaming() && canRename() && page()?.area === 'settings'
      ? props.spaceId
      : null
  );
  return (
    <>
      <Show when={page()}>
        {(current) => (
          <SpaceManagement
            visible={renameSpaceId() === null}
            spaceId={props.spaceId}
            spaceName={props.spaceName}
            page={current()}
            onNavigate={props.overlays.navigate}
            onClose={() => props.overlays.navigate(null)}
            onRename={canRename() ? () => setRenaming(true) : undefined}
            canManage={canManage()}
          />
        )}
      </Show>
      <Show when={props.overlays.activityOpen()}>
        <SpaceActivitySheet
          items={props.feed.items()}
          describe={props.feed.describe}
          onClose={props.overlays.closeActivity}
        />
      </Show>
      <DecisionSubject subject={renameSpaceId()}>
        {(spaceId, pending) => (
          <RenameSpaceModal
            spaceId={spaceId}
            visible={pending()}
            onClose={() => setRenaming(false)}
          />
        )}
      </DecisionSubject>
      <DecisionSubject subject={props.overlays.removing()}>
        {(person, pending) => (
          <RemoveSpacePersonModal
            spaceId={props.spaceId}
            person={person}
            visible={pending()}
            onClose={() => props.overlays.setRemoving(null)}
          />
        )}
      </DecisionSubject>
    </>
  );
}
