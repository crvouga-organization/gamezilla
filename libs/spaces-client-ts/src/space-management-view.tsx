import { Handles } from '@libs/test-ids-shared-ts/handles';
import { SoundPreferenceRows } from '@pkgs/design-system-client-ts/sound-controls';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Surface } from '@pkgs/ui-root-client-ts/semantic-surface';

import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { Tabs } from '@pkgs/ui-root-client-ts/tabs';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { SpaceManagementPage } from './space-management-context';

export type SpaceManagementViewProps = {
  readonly page: SpaceManagementPage;
  readonly onNavigate: (next: SpaceManagementPage) => void;
  readonly onClose: () => void;
  readonly people: JSX.Element;
  readonly sharing: JSX.Element;
  readonly presenceOnly?: boolean | undefined;
  readonly spaceName: string;
  readonly onRename?: (() => void) | undefined;
  /** Shows the General tab in Settings; everyone else sees Sound onward. */
  readonly canManage?: boolean | undefined;
};

type ManagementTab = SpaceManagementPage['tab'];

function GeneralSettings(props: {
  readonly spaceName: string;
  readonly onRename?: (() => void) | undefined;
}): JSX.Element {
  return (
    <StackHorizontal align="center" justify="between" gap="md">
      <StackVertical grow shrink gap="xs">
        <Heading purpose="item">
          <Trans>Space name</Trans>
        </Heading>
        <Narrative
          purpose="body"
          dataSet={{ testid: Handles.spaceSettingsName }}
        >
          {props.spaceName}
        </Narrative>
      </StackVertical>
      <Show when={props.onRename} keyed>
        {(rename) => (
          <Action
            purpose="alternative"
            label={<Trans>Edit name</Trans>}
            run={rename}
            dataSet={{ testid: Handles.spaceRename }}
          />
        )}
      </Show>
    </StackHorizontal>
  );
}

function ManagementTabBody(props: {
  readonly tab: ManagementTab;
  readonly spaceName: string;
  readonly onRename?: (() => void) | undefined;
  readonly people: JSX.Element;
  readonly sharing: JSX.Element;
}): JSX.Element {
  return (
    <StackVertical paddingY="md" gap="sm">
      <Switch>
        <Match when={props.tab === 'general'}>
          <GeneralSettings
            spaceName={props.spaceName}
            onRename={props.onRename}
          />
        </Match>
        <Match when={props.tab === 'sound'}>
          <SoundPreferenceRows />
        </Match>
        <Match when={props.tab === 'people'}>{props.people}</Match>
        <Match when={props.tab === 'sharing'}>{props.sharing}</Match>
      </Switch>
    </StackVertical>
  );
}

/** Shows a space’s people, sharing and settings. */
export function SpaceManagementView(
  props: SpaceManagementViewProps
): JSX.Element {
  const { t } = useLingui();
  const settings = () => props.page.area === 'settings';
  const tabs = (): { value: ManagementTab; label: string }[] => [
    ...(settings() && props.canManage === true
      ? [{ value: 'general' as const, label: t`General` }]
      : []),
    ...(settings() ? [{ value: 'sound' as const, label: t`Sound` }] : []),
    { value: 'people' as const, label: t`People` },
    { value: 'sharing' as const, label: t`Sharing` },
  ];
  const navigateTab = (tab: ManagementTab): void => {
    if (settings()) props.onNavigate({ area: 'settings', tab });
    else if (tab === 'people' || tab === 'sharing')
      props.onNavigate({ area: 'people', tab });
  };
  return (
    <Surface
      purpose={settings() ? 'settings' : 'activity'}
      visible
      title={settings() ? t`Space settings` : t`People in this space`}
      onClose={() => props.onClose()}
      closeDataSet={{
        testid:
          props.page.tab === 'sharing'
            ? Handles.spaceShareClose
            : Handles.spaceMembersClose,
      }}
    >
      <Show when={!props.presenceOnly} fallback={props.people}>
        <Tabs
          aria-label={settings() ? t`Space settings` : t`People and sharing`}
          testId={Handles.spaceManagementTabs}
          items={tabs()}
          value={props.page.tab}
          onValueChange={navigateTab}
        >
          {(tab) => (
            <ManagementTabBody
              tab={tab}
              spaceName={props.spaceName}
              onRename={props.onRename}
              people={props.people}
              sharing={props.sharing}
            />
          )}
        </Tabs>
      </Show>
    </Surface>
  );
}
