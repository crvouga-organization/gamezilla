import { Preferences } from '@platform/design-system-client/preferences';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Topics } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { SpaceManagementPage } from './space-management-context';
import {
  SpaceThemePicker,
  type SpaceThemeSettings,
} from './space-theme-picker';

export type SpaceManagementViewProps = {
  readonly visible?: boolean | undefined;
  readonly page: SpaceManagementPage;
  readonly onNavigate: (next: SpaceManagementPage) => void;
  readonly onClose: () => void;
  readonly people: JSX.Element;
  readonly themeSettings?: SpaceThemeSettings | undefined;
  readonly onActivity?: (() => void) | undefined;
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

function ManagementTabBody(props: {
  readonly tab: ManagementTab;
  readonly themeSettings?: SpaceThemeSettings | undefined;
  readonly spaceName: string;
  readonly onRename?: (() => void) | undefined;
  readonly people: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="members">
      <Switch>
        <Match when={props.tab === 'general'}>
          <GeneralSettings
            spaceName={props.spaceName}
            onRename={props.onRename}
          />
        </Match>
        <Match when={props.tab === 'sound'}>
          <Preferences scope="space" />
        </Match>
        <Match when={props.tab === 'people'}>{props.people}</Match>
        <Match when={props.tab === 'theme'}>
          <SpaceThemePicker
            spaceName={props.spaceName}
            settings={props.themeSettings}
          />
        </Match>
      </Switch>
    </Section>
  );
}

function PeoplePanel(
  props: Pick<SpaceManagementViewProps, 'people' | 'onActivity'>
): JSX.Element {
  return (
    <Section purpose="members">
      <Show when={props.onActivity} keyed>
        {(open) => (
          <Action
            purpose="alternative"
            label={<Trans>See activity</Trans>}
            run={open}
            dataSet={{ testid: Handles.spaceActivityButton }}
          />
        )}
      </Show>
      {props.people}
    </Section>
  );
}

/** Shows a space’s people, sharing and settings. */
export function SpaceManagementView(
  props: SpaceManagementViewProps
): JSX.Element {
  const { t } = useLingui();
  const settings = () => props.page.area === 'settings';
  const tabs = (): { value: ManagementTab; label: string }[] => [
    ...(props.canManage === true
      ? [{ value: 'general' as const, label: t`General` }]
      : []),
    { value: 'sound' as const, label: t`Sound` },
    { value: 'people' as const, label: t`People` },
    { value: 'theme' as const, label: t`Theme` },
  ];
  const navigateTab = (tab: ManagementTab): void => {
    if (settings()) props.onNavigate({ area: 'settings', tab });
  };
  return (
    <Surface
      purpose={settings() ? 'settings' : 'activity'}
      visible={props.visible ?? true}
      title={settings() ? t`Space settings` : t`People in this space`}
      onClose={() => props.onClose()}
      closeDataSet={{ testid: Handles.spaceMembersClose }}
    >
      <Show
        when={settings()}
        fallback={
          <PeoplePanel people={props.people} onActivity={props.onActivity} />
        }
      >
        <Topics
          purpose="sections"
          label={t`Space settings`}
          testId={Handles.spaceManagementTabs}
          topics={tabs()}
          current={props.page.tab}
          choose={navigateTab}
          keepMounted
        >
          {(tab) => (
            <ManagementTabBody
              tab={tab}
              themeSettings={props.themeSettings}
              spaceName={props.spaceName}
              onRename={props.onRename}
              people={props.people}
            />
          )}
        </Topics>
      </Show>
    </Surface>
  );
}
