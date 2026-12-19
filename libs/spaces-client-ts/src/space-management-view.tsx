import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Preferences } from '@pkgs/design-system-client-ts/preferences';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Topics } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { SpaceManagementPage } from './space-management-context';

export type SpaceManagementViewProps = {
  readonly visible?: boolean | undefined;
  readonly page: SpaceManagementPage;
  readonly onNavigate: (next: SpaceManagementPage) => void;
  readonly onClose: () => void;
  readonly people: JSX.Element;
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
      </Switch>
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
        when={settings() && !props.presenceOnly}
        fallback={<Section purpose="members">{props.people}</Section>}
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
