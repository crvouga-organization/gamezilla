import type { SyntheticPopulationEventView } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { SyntheticPopulationEventsTable } from './synthetic-population-events-table';
import {
  syntheticUserCrumbs,
  useRefreshAction,
} from './synthetic-population-frame';

export type SyntheticUserName = {
  readonly id: string;
  readonly username: string;
};

export type SyntheticUserEventsScreenViewProps = {
  /** Set when the person may not inspect Synthetic Users; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Whose events, once read; names the way back to its control panel. */
  readonly user: SyntheticUserName | undefined;
  /** The events last read; kept in view while the next read runs. */
  readonly events: readonly SyntheticPopulationEventView[] | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onRefresh: () => void;
};

function EventsScreen(props: {
  readonly population: SyntheticUserEventsScreenViewProps;
}): JSX.Element {
  const refresh = useRefreshAction(props.population);
  return (
    <Page
      purpose="history"
      route="synthetic-user-events"
      trail={syntheticUserCrumbs(props.population.user, {
        name: <Trans>Event timeline</Trans>,
      })}
      actions={refresh()}
    >
      <SyntheticPopulationEventsTable
        events={props.population.events}
        loading={props.population.loading}
        failed={props.population.failed}
        onRetry={() => props.population.onRefresh()}
      />
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/:id/events`, presentational: what one
 * Synthetic User recorded, as a searchable table newest first; a row opens
 * its context read-only. Its loading, refreshing, failed, empty and denied
 * states are distinct. `SyntheticUserEventsScreen` wires it.
 */
export function SyntheticUserEventsScreenView(
  props: SyntheticUserEventsScreenViewProps
): JSX.Element {
  return (
    <Show when={props.denial} fallback={<EventsScreen population={props} />}>
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
