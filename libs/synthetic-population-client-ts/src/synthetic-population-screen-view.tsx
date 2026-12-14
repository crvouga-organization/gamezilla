import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { panelCrumbs } from './synthetic-population-frame';

export type SyntheticPopulationDestination =
  | 'directory'
  | 'workers'
  | 'events'
  | 'settings';

export type SyntheticPopulationScreenViewProps = {
  /** Set when the person may not open the panel; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Offers the population settings form. */
  readonly canConfigure: boolean;
  readonly onOpen: (destination: SyntheticPopulationDestination) => void;
};

function SyntheticPopulationHub(props: {
  readonly population: SyntheticPopulationScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Page
      purpose="settings"
      route="synthetic-population"
      trail={panelCrumbs([])}
    >
      <Collection scope="topic" title={<Trans>Synthetic Population</Trans>}>
        <Entry
          behavior="open"
          topic="syntheticUsers"
          title={t`Synthetic Users`}
          description={t`Every Synthetic User, what each is doing and its control panel`}
          run={() => props.population.onOpen('directory')}
          dataSet={{ testid: 'synthetic-population-open-directory' }}
        />
        <Entry
          behavior="open"
          topic="workers"
          title={t`Workers`}
          description={t`The Synthetic Population Workers that run them, and their health`}
          run={() => props.population.onOpen('workers')}
          dataSet={{ testid: 'synthetic-population-open-workers' }}
        />
        <Entry
          behavior="open"
          topic="eventLog"
          title={t`Events`}
          description={t`What the Synthetic Population recorded, newest first`}
          run={() => props.population.onOpen('events')}
          dataSet={{ testid: 'synthetic-population-open-events' }}
        />
      </Collection>
      <Show when={props.population.canConfigure}>
        <Collection scope="topic" title={<Trans>Settings</Trans>}>
          <Entry
            behavior="open"
            topic="populationSettings"
            title={t`Population settings`}
            description={t`How many Synthetic Users there are and how they run`}
            run={() => props.population.onOpen('settings')}
            dataSet={{ testid: 'synthetic-population-open-settings' }}
          />
        </Collection>
      </Show>
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users`, presentational: the Synthetic
 * Population panel's hub. It only links onward: to the Synthetic Users, the
 * workers and the recorded events (each a table of its own) and, for those
 * who may configure it, the population settings form. It reads nothing, so
 * it has no loading or failed state; its denied state replaces it.
 * `SyntheticPopulationScreen` wires it.
 */
export function SyntheticPopulationScreenView(
  props: SyntheticPopulationScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<SyntheticPopulationHub population={props} />}
    >
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
