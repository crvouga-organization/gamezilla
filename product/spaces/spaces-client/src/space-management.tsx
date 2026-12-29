import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useServerNeed } from '@product/app-env-client/server-need';
import type { MembershipTheme } from '@product/permissions-shared/membership-themes';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { setSpaceThemeMutation } from '@product/spaces-shared/space-settings-mutations';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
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
import { useSpaceMutationControl } from './use-space-mutation-control';
import { useSpacePeople } from './use-space-people';
import { useSpaceTheme } from './use-space-theme';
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

function spaceShareUrl(origin: string | undefined, spaceId: string): string {
  if (origin !== undefined && origin.length > 0) {
    return `${origin}/space/${spaceId}`;
  }
  return `/space/${spaceId}`;
}

function SpacePeopleActions(props: {
  readonly spaceId: string;
  readonly spaceName: string;
  readonly listedIds: ReadonlySet<string>;
}): JSX.Element {
  const { t } = useLingui();
  const env = useOptionalClientEnv();
  const canManageMembers = useSpaceCan(
    () => props.spaceId,
    PERMISSION.spacesManageMembers
  );
  const discovery = useSpaceDiscovery(() => props.spaceId);
  const nativeShare = () => env?.shareLink !== undefined;
  const onShare = async (): Promise<void> => {
    const shareLink = env?.shareLink;
    if (shareLink !== undefined) {
      const trimmed = props.spaceName.trim();
      await shareLink(`/space/${props.spaceId}`, {
        ...(trimmed.length > 0 ? { title: trimmed } : {}),
        text: trimmed.length > 0 ? t`Join ${trimmed}` : t`Join my space`,
      });
      return;
    }
    await env?.clipboard.writeText(spaceShareUrl(env.origin(), props.spaceId));
  };

  return (
    <Show
      when={canManageMembers()}
      fallback={
        <SpaceSharingPanel
          onShare={onShare}
          shareMode={nativeShare() ? 'native' : 'copy'}
          canManage={false}
          youHost={canManageMembers()}
        />
      }
    >
      <SpaceShareAddPeople spaceId={props.spaceId} listedIds={props.listedIds}>
        {(parts) => (
          <SpaceSharingPanel
            onShare={onShare}
            shareMode={nativeShare() ? 'native' : 'copy'}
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

function useThemeSettings(props: Props) {
  const spaceId = () => props.spaceId;
  const current = useSpaceTheme(spaceId);
  const canApply = useSpaceCan(spaceId, PERMISSION.spacesApplyTheme);
  const capture = useSpaceMutationControl();
  const sync = useSyncEngine();
  const client = useMutationClient();
  const save = async (theme: MembershipTheme) => {
    const args = await capture(
      { spaceId: spaceId(), theme },
      sync.status().online
    );
    const result = await client.mutate(setSpaceThemeMutation, args);
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
  return () => ({
    current: current(),
    canApply: canApply(),
    save: props.canManage ? save : undefined,
  });
}

/**
 * The shared People and Settings pages with live space data. Removing a
 * person asks in a dialog of its own, over the page.
 */
export function SpaceManagement(props: Props): JSX.Element {
  const session = useSpaceSessionStatus();
  const presenceOnly = () => session?.following === true;
  const showsPeople = () => props.page.tab === 'people';
  useServerNeed('space-people', () => props.visible !== false && showsPeople());
  const { entries, isLoading } = useSpaceUserEntries(() => props.spaceId);
  const accessPeople = useSpacePeople(() => entries().map((e) => e.userId));
  const listedIds = createMemo(() => new Set(entries().map((e) => e.userId)));
  const host = useSpaceHostMembershipDisplay(() => props.spaceId);
  const theme = useThemeSettings(props);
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
        themeSettings={theme()}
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
