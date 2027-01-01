import { useLingui } from '@platform/lingui-solid-client/macro';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { useServerNeed } from '@product/app-env-client/server-need';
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
import { type SpaceAudience, useSpaceDiscovery } from './use-space-discovery';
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
  readonly audience: SpaceAudience;
}): JSX.Element {
  const { t } = useLingui();
  const link = useSpaceLink();
  const canManageMembers = useSpaceCan(
    () => props.spaceId,
    PERMISSION.spacesManageMembers
  );
  const prepare = () => link.prepare(props.spaceId, 'share-link');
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
          onPrepare={prepare()}
          onShare={onShare}
          shareMode={link.isNative() ? 'native' : 'copy'}
          canManage={false}
          audience={props.audience}
        />
      }
    >
      <SpaceShareAddPeople spaceId={props.spaceId} listedIds={props.listedIds}>
        {(parts) => (
          <SpaceSharingPanel
            onPrepare={prepare()}
            onShare={onShare}
            shareMode={link.isNative() ? 'native' : 'copy'}
            canManage
            addPeople={parts.trigger}
            addPeopleFeedback={parts.feedback}
            youHost
            audience={props.audience}
          />
        )}
      </SpaceShareAddPeople>
    </Show>
  );
}

function useSpacePeopleNeed(
  props: Pick<Props, 'visible' | 'page' | 'spaceId'>
) {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const active = useScreenActive();
  const visible = () =>
    active() && props.visible !== false && props.page.tab === 'people';
  useServerNeed(
    'space-people',
    () =>
      visible() &&
      (localSoloSpaces === null ||
        (localSoloSpaces.ready() && !localSoloSpaces.isLocal(props.spaceId)))
  );
  return visible;
}

/**
 * The shared People and Settings pages with live space data. Removing a
 * person asks in a dialog of its own, over the page.
 */
export function SpaceManagement(props: Props): JSX.Element {
  const session = useSpaceSessionStatus();
  const presenceOnly = () => session?.following === true;
  const showsPeople = useSpacePeopleNeed(props);
  const discovery = useSpaceDiscovery(() => props.spaceId);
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
        discovery={props.canManage ? discovery() : undefined}
        presenceOnly={presenceOnly()}
        invitation={() => (
          <SpacePeopleActions
            spaceId={props.spaceId}
            spaceName={props.spaceName}
            listedIds={listedIds()}
            audience={discovery()}
          />
        )}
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
