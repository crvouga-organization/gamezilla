import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Edit } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Failure, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type ConfigurationDraft,
  type ConfigurationField,
  SyntheticPopulationConfiguration,
} from './synthetic-population-configuration';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { panelCrumbs } from './synthetic-population-frame';

export type SyntheticPopulationSettingsScreenViewProps = {
  /** Set when the person may not configure; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** The saved settings have been read, so the form can be edited. */
  readonly ready: boolean;
  /** The first read is under way. */
  readonly loading: boolean;
  /** The first read failed; its retry reads again. */
  readonly failed: boolean;
  readonly onRetry: () => void;
  /** The form as typed. */
  readonly fields: ConfigurationDraft;
  /** The typed settings are valid and known; otherwise Save is disabled. */
  readonly canSave: boolean;
  readonly onChangeField: (field: ConfigurationField, value: string) => void;
  /** Saves the typed settings; the footer shows progress, a toast the outcome. */
  readonly onSave: () => Promise<void>;
  /** Leaves the form without saving. */
  readonly onCancel: () => void;
};

function SettingsForm(props: {
  readonly settings: Pick<
    SyntheticPopulationSettingsScreenViewProps,
    'onSave' | 'canSave' | 'onCancel' | 'fields' | 'onChangeField'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Edit
      subject="population"
      route="synthetic-population-settings"
      trail={panelCrumbs([{ name: <Trans>Population settings</Trans> }])}
      save={{
        label: t`Save synthetic population`,
        pending: t`Saving…`,
        success: t`Population settings saved`,
        failure: t`Couldn't save population settings`,
        run: () => props.settings.onSave(),
        get allowed() {
          return props.settings.canSave;
        },
        dataSet: { testid: 'synthetic-population-save' },
      }}
      cancel={{ label: t`Cancel`, run: () => props.settings.onCancel() }}
    >
      <SyntheticPopulationConfiguration
        fields={props.settings.fields}
        change={props.settings.onChangeField}
      />
    </Edit>
  );
}

function SettingsWait(props: {
  readonly settings: Pick<
    SyntheticPopulationSettingsScreenViewProps,
    'failed' | 'onRetry'
  >;
}): JSX.Element {
  return (
    <Page
      purpose="editor"
      route="synthetic-population-settings"
      trail={panelCrumbs([{ name: <Trans>Population settings</Trans> }])}
    >
      <Show
        when={props.settings.failed}
        fallback={
          <Loading
            scope="section"
            caption={<Trans>Reading population settings…</Trans>}
          />
        }
      >
        <Failure
          scope="section"
          title={<Trans>Population settings could not be loaded.</Trans>}
          body={<Trans>Check your connection and try again.</Trans>}
          retry={{ onClick: () => props.settings.onRetry() }}
        />
      </Show>
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/settings`, presentational: the
 * desired synthetic population form, the only form on its screen, with
 * Save and Cancel in the footer. The population's size comes first, with
 * the workers it needs said under it; lengths of time are typed in the unit
 * they are whole in (seconds, minutes) and each field says what it does.
 * Until the saved settings are read it
 * shows loading or a retryable failure without the form, so nothing
 * unknown is saved over; its denied state replaces it.
 * `SyntheticPopulationSettingsScreen` wires it.
 */
export function SyntheticPopulationSettingsScreenView(
  props: SyntheticPopulationSettingsScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={
        <Show when={props.ready} fallback={<SettingsWait settings={props} />}>
          <SettingsForm settings={props} />
        </Show>
      }
    >
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
