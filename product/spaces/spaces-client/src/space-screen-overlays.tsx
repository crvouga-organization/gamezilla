import { deferredComponent } from '@platform/async-client/deferred-component';
import { useClock } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { NoteActivity } from '@product/spaces-shared/space-activity';
import type { SpaceFeedItem } from '@product/spaces-shared/space-feed';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import {
  RenameSpaceModal,
  SpaceActivitySheet,
} from './deferred-space-overlays';
import {
  SPACE_SETTINGS_HOME,
  type SpaceManagementPage,
  useSpaceManagement,
} from './space-management-context';
import type { SpacePerson } from './space-person-view';
import { useSpaceRoomClientId } from './space-room-context';
import type { SpaceFeedLine } from './use-space-feed-words';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSendWaiting,
} from './use-space-room-selector';

const RemoveSpacePersonModal = deferredComponent(
  () => import('./remove-space-person-modal'),
  'RemoveSpacePersonModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

const SpaceManagement = deferredComponent(
  () => import('./space-management'),
  'SpaceManagement',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

export function useSpaceOverlays() {
  const clock = useClock();
  const [page, navigate] = useSpaceManagement();
  const dispatch = useSpaceRoomDispatch();
  const clientId = useSpaceRoomClientId();
  const [removing, setRemoving] = createSignal<SpacePerson | null>(null);
  function openPeople(area: 'people' | 'invite'): void {
    const id = clientId();
    if (id !== null && isViewingSpaceClient(id)) {
      dispatch(NoteActivity({ clientId: id, at: clock.now() }));
    }
    navigate({ area, tab: 'people' });
  }
  const [activityOpen, setActivityOpen] = createSignal(false);
  const sendWaiting = useSpaceRoomSendWaiting();
  return {
    page,
    navigate,
    activityOpen,
    openActivity: () => {
      sendWaiting();
      navigate(null);
      setActivityOpen(true);
    },
    closeActivity: () => setActivityOpen(false),
    openMembers: () => openPeople('people'),
    removing,
    setRemoving,
    openSharing: () => openPeople('invite'),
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
  createSteadyEffect(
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
  readonly onStop?: (() => void) | undefined;
  readonly onLeave?: (() => void) | undefined;
  readonly overlays: SpaceOverlays;
  readonly feed: {
    readonly items: () => readonly SpaceFeedItem[];
    readonly describe: (item: SpaceFeedItem) => SpaceFeedLine;
  };
};

export function SpaceScreenOverlays(
  props: SpaceScreenOverlaysProps
): JSX.Element {
  const [renaming, setRenaming] = createSignal(false);
  useCloseOnHandoff(props.overlays, () => setRenaming(false));
  const page = () => shownPage(props.overlays.page(), props.canManage);
  const heldPage = createMemo<SpaceManagementPage | null>(
    (previous) => page() ?? previous ?? null
  );
  const activityMounted = createMemo<boolean>(
    (was) => was === true || props.overlays.activityOpen()
  );
  const renameSpaceId = createMemo(() =>
    renaming() && props.canRename && page()?.area === 'settings'
      ? props.spaceId
      : null
  );
  return (
    <>
      <Show when={heldPage()}>
        {(current) => (
          <SpaceManagement
            visible={page() !== null && renameSpaceId() === null}
            spaceId={props.spaceId}
            spaceName={props.spaceName}
            page={current()}
            onNavigate={props.overlays.navigate}
            onActivity={props.overlays.openActivity}
            onClose={() => props.overlays.navigate(null)}
            onRename={props.canRename ? () => setRenaming(true) : undefined}
            onStop={props.onStop}
            onLeave={props.onLeave}
            canManage={props.canManage}
          />
        )}
      </Show>
      <Show when={activityMounted()}>
        <SpaceActivitySheet
          visible={props.overlays.activityOpen()}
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
