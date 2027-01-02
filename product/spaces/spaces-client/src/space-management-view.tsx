import { createSteadyEffect } from '@platform/clock-client/steady';
import { Preferences } from '@platform/design-system-client/preferences';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section, Topics } from '@platform/ui-semantic-client/semantic-section';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { RosterWithInvitation } from '@product/collab-ui-client/presence';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';
import type { SpaceManagementPage } from './space-management-context';
import type { SpaceDiscovery } from './use-space-discovery';

export type SpaceManagementViewProps = {
  readonly visible?: boolean | undefined;
  readonly page: SpaceManagementPage;
  readonly onNavigate: (next: SpaceManagementPage) => void;
  readonly onClose: () => void;
  readonly people: JSX.Element;
  readonly invitation?: (() => JSX.Element) | undefined;
  readonly discovery?: SpaceDiscovery | undefined;
  readonly onActivity?: (() => void) | undefined;
  readonly presenceOnly?: boolean | undefined;
  readonly spaceName: string;
  readonly onRename?: (() => void) | undefined;
  readonly onStop?: (() => void) | undefined;
  readonly onLeave?: (() => void) | undefined;
  /** Shows the General tab in Settings; everyone else sees Sound onward. */
  readonly canManage?: boolean | undefined;
};

type ManagementTab = SpaceManagementPage['tab'];

function GeneralSettings(props: {
  readonly spaceName: string;
  readonly onRename?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Section purpose="control">
      <Section purpose="details">
        <Heading purpose="section">
          <Trans>Space name</Trans>
        </Heading>
        <Narrative
          purpose="body"
          dataSet={{ testid: Handles.spaceSettingsName }}
        >
          {props.spaceName}
        </Narrative>
      </Section>
      <Show when={props.onRename} keyed>
        {(rename) => (
          <Action
            purpose="alternative"
            task="edit"
            label={<Trans>Edit name</Trans>}
            run={rename}
            dataSet={{ testid: Handles.spaceRename }}
          />
        )}
      </Show>
    </Section>
  );
}

function Discoverability(props: {
  readonly discovery: SpaceDiscovery;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic">
      <PreferenceToggle
        title={
          props.discovery.visibility === 'public'
            ? t`Let anyone find this space`
            : t`List this space in Discover`
        }
        description={
          props.discovery.visibility === 'public'
            ? t`When this is on, people you don't know see it under Discover and can join. Your friends can always see it.`
            : t`Listing this space doesn't change who can join.`
        }
        value={props.discovery.anyone === true}
        disabled={props.discovery.anyone === undefined}
        change={(anyone) => props.discovery.change(anyone)}
        switchDataSet={{ testid: Handles.spaceLetAnyoneFind }}
      />
    </Collection>
  );
}

function PeoplePanel(props: {
  readonly people: JSX.Element;
  readonly onActivity?: (() => void) | undefined;
  readonly onInvite?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Section purpose="members">
      <Show when={props.onActivity} keyed>
        {(open) => (
          <Action
            purpose="support"
            task="history"
            label={<Trans>See activity</Trans>}
            opens="dialog"
            run={open}
            dataSet={{ testid: Handles.spaceActivityButton }}
          />
        )}
      </Show>
      <Show when={props.onInvite} fallback={props.people} keyed>
        {(open) => (
          <RosterWithInvitation open={open} testId={Handles.spaceInviteFriends}>
            {props.people}
          </RosterWithInvitation>
        )}
      </Show>
    </Section>
  );
}

/**
 * Stopping or leaving is for the whole account, so a device that only follows
 * another cannot do it. A guest may still leave while play is disconnected.
 */
function SpaceEndSettingsAction(props: {
  readonly view: SpaceManagementViewProps;
}): JSX.Element {
  const session = useSpaceSessionStatus();
  const following = () => session?.following === true;
  return (
    <Show when={props.view.onStop ?? props.view.onLeave}>
      <Section purpose="control">
        <Show
          when={props.view.onStop}
          keyed
          fallback={
            <Show when={props.view.onLeave} keyed>
              {(leave) => (
                <Action
                  purpose="request-removal"
                  task="leave"
                  label={<Trans>Leave space</Trans>}
                  disabled={following() && session?.paused !== true}
                  run={() => {
                    props.view.onClose();
                    leave();
                  }}
                  dataSet={{ testid: Handles.spaceLeave }}
                />
              )}
            </Show>
          }
        >
          {(stop) => (
            <Action
              purpose="request-removal"
              task="stop"
              label={<Trans>Stop space</Trans>}
              disabled={following()}
              run={() => {
                props.view.onClose();
                stop();
              }}
              dataSet={{ testid: Handles.spaceStop }}
            />
          )}
        </Show>
      </Section>
    </Show>
  );
}

function Settings(props: {
  readonly view: SpaceManagementViewProps;
  readonly onInvite?: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const tabs = (): { value: ManagementTab; label: string }[] => [
    ...(props.view.canManage === true
      ? [{ value: 'general' as const, label: t`General` }]
      : []),
    { value: 'sound' as const, label: t`Sound` },
    { value: 'people' as const, label: t`People` },
  ];
  return (
    <Section purpose="members">
      <Topics
        purpose="sections"
        label={t`Space settings`}
        testId={Handles.spaceManagementTabs}
        topics={tabs()}
        current={props.view.page.tab}
        choose={(tab) => props.view.onNavigate({ area: 'settings', tab })}
        keepMounted
      >
        {(tab) => (
          <Switch>
            <Match when={tab === 'general' && props.view.canManage}>
              <Section purpose="members">
                <GeneralSettings
                  spaceName={props.view.spaceName}
                  onRename={props.view.onRename}
                />
                <Show when={!props.view.presenceOnly && props.view.discovery}>
                  {(discovery) => <Discoverability discovery={discovery()} />}
                </Show>
              </Section>
            </Match>
            <Match when={tab === 'sound'}>
              <Section purpose="members">
                <Preferences scope="space" />
              </Section>
            </Match>
            <Match when={tab === 'people'}>
              <PeoplePanel
                people={props.view.people}
                onInvite={props.onInvite}
              />
            </Match>
          </Switch>
        )}
      </Topics>
      <SpaceEndSettingsAction view={props.view} />
    </Section>
  );
}

/** A direct invitation closes to the room. Inviting from People keeps the list in place. */
export function SpaceManagementView(
  props: SpaceManagementViewProps
): JSX.Element {
  const { t } = useLingui();
  const [inviting, setInviting] = createSignal(false);
  createSteadyEffect(
    () => props.visible !== false,
    (open) => {
      if (!open) setInviting(false);
    }
  );
  const settings = () => props.page.area === 'settings';
  const invite = () => (props.presenceOnly ? undefined : props.invitation);
  const direct = () => props.page.area === 'invite' && !!invite();
  const open = () => setInviting(true);
  const onInvite = () => (invite() ? open : undefined);
  return (
    <>
      <Surface
        purpose={settings() ? 'settings' : 'activity'}
        visible={props.visible !== false && !direct()}
        title={settings() ? t`Space settings` : t`People in this space`}
        onClose={props.onClose}
        closeDataSet={{ testid: Handles.spaceMembersClose }}
      >
        <Show
          when={settings()}
          fallback={
            <PeoplePanel
              people={props.people}
              onActivity={props.onActivity}
              onInvite={onInvite()}
            />
          }
        >
          <Settings view={props} onInvite={onInvite()} />
        </Show>
      </Surface>
      <Surface
        purpose="decision"
        visible={
          props.visible !== false &&
          props.page.tab === 'people' &&
          !!invite() &&
          (direct() || inviting())
        }
        title={t`Invite people`}
        onClose={() => (direct() ? props.onClose() : setInviting(false))}
        closeDataSet={{ testid: Handles.spaceShareClose }}
      >
        {invite()?.()}
      </Surface>
    </>
  );
}
