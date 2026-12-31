import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import {
  useLiveSocket,
  useServerNeed,
} from '@product/app-env-client/server-need';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { RemoveSpacePersonModal } from './remove-space-person-modal';
import {
  SpaceManagementView,
  type SpaceManagementViewProps,
} from './space-management-view';
import { SpaceMemberRoster } from './space-member-roster';
import type { SpacePerson } from './space-person-view';
import { SpaceShareAddPeople } from './space-share-add-people';
import { SpaceSharingPanel } from './space-sharing-panel';
import { useSpaceCan } from './use-space-can';
import { useSpaceDiscovery } from './use-space-discovery';
import { useSpaceHostMembershipDisplay } from './use-space-host-membership-display';
import { useSpaceLink } from './use-space-link';
import { useSpacePeople } from './use-space-people';
import { useSpaceUserEntries } from './use-space-user-entries';

type Props = Pick<
  SpaceManagementViewProps,
  | 'visible'
  | 'page'
  | 'spaceName'
  | 'onNavigate'
  | 'onClose'
  | 'onRename'
  | 'onActivity'
  | 'canManage'
> & { readonly spaceId: string };

function SpacePeopleActions(props: {
  readonly spaceId: string;
  readonly spaceName: string;
  readonly listedIds: ReadonlySet<string>;
}): JSX.Element {
  const { t } = useLingui();
  const link = useSpaceLink();
  const canManageMembers = useSpaceCan(
    () => props.spaceId,
    PERMISSION.spacesManageMembers
  );
  const discovery = useSpaceDiscovery(() => props.spaceId);
  const onShare = (): Promise<void> => {
    const trimmed = props.spaceName.trim();
    return link.share(props.spaceId, 'share-link', {
      ...(trimmed.length > 0 ? { title: trimmed } : {}),
      text: trimmed.length > 0 ? t`Join ${trimmed}` : t`Join my space`,
    });
  };

  return (
    <Show
      when={canManageMembers()}
      fallback={
        <SpaceSharingPanel
          onShare={onShare}
          shareMode={link.isNative() ? 'native' : 'copy'}
          canManage={false}
          youHost={canManageMembers()}
        />
      }
    >
      <SpaceShareAddPeople spaceId={props.spaceId} listedIds={props.listedIds}>
        {(parts) => (
          <SpaceSharingPanel
            onShare={onShare}
            shareMode={link.isNative() ? 'native' : 'copy'}
            canManage
            addPeople={parts.trigger}
            addPeopleFeedback={parts.feedback}
            youHost={canManageMembers()}
            discovery={discovery()}
          />
        )}
      </SpaceShareAddPeople>
    </Show>
  );
}

function useSpacePeopleNeed(
  props: Pick<Props, 'visible' | 'spaceId'>,
  showsPeople: () => boolean
): void {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  useServerNeed(
    'space-people',
    () => props.visible !== false && showsPeople(),
    { liveSocket: false }
  );
  useLiveSocket(
    'space-people',
    () =>
      props.visible !== false &&
      showsPeople() &&
      (localSoloSpaces === null ||
        (localSoloSpaces.ready() && !localSoloSpaces.isLocal(props.spaceId)))
  );
}

/**
 * The shared People and Settings pages with live space data. Removing a
 * person asks in a dialog of its own, over the page.
 */
export function SpaceManagement(props: Props): JSX.Element {
  const session = useSpaceSessionStatus();
  const presenceOnly = () => session?.following === true;
  const showsPeople = () => props.page.tab === 'people';
  useSpacePeopleNeed(props, showsPeople);
  const { entries, isLoading } = useSpaceUserEntries(() => props.spaceId);
  const accessPeople = useSpacePeople(() => entries().map((e) => e.userId));
  const listedIds = createMemo(() => new Set(entries().map((e) => e.userId)));
  const host = useSpaceHostMembershipDisplay(() => props.spaceId);
  const [removing, setRemoving] = createSignal<SpacePerson | null>(null);
  return (
    <>
      <SpaceManagementView
        visible={props.visible}
        page={props.page}
        onNavigate={props.onNavigate}
        onClose={props.onClose}
        spaceName={props.spaceName}
        onRename={props.onRename}
        onActivity={props.onActivity}
        canManage={props.canManage}
        people={
          <SpaceMemberRoster
            onInvited={props.onClose}
            spaceId={props.spaceId}
            visible={showsPeople()}
            accessPeople={accessPeople()}
            hostId={host()?.profileId ?? null}
            loading={
              presenceOnly() || session?.readOnly === true ? false : isLoading()
            }
            presenceOnly={presenceOnly()}
            onRemove={
              session?.readOnly ? undefined : (person) => setRemoving(person)
            }
            actions={
              <SpacePeopleActions
                spaceId={props.spaceId}
                spaceName={props.spaceName}
                listedIds={listedIds()}
              />
            }
          />
        }
      />
      <DecisionSubject subject={removing()}>
        {(person, pending) => (
          <RemoveSpacePersonModal
            spaceId={props.spaceId}
            person={person}
            visible={pending()}
            onClose={() => setRemoving(null)}
          />
        )}
      </DecisionSubject>
    </>
  );
}
