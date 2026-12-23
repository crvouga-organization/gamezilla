import type { SyntheticPopulationEventView } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { SyntheticPopulationEventsTable } from './synthetic-population-events-table';
import { panelCrumbs, useRefreshAction } from './synthetic-population-frame';

export type SyntheticPopulationEventsScreenViewProps = {
  /** Set when the person may not open the panel; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** The events last read; kept in view while the next read runs. */
  readonly events: readonly SyntheticPopulationEventView[] | undefined;
  /** The read returned as many events as it may: older ones exist unseen. */
  readonly capped?: boolean | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onRefresh: () => void;
  /** Opens the control panel of the Synthetic User an event belongs to. */
  readonly onOpenUser?: ((id: string) => void) | undefined;
};

function EventsScreen(props: {
  readonly population: SyntheticPopulationEventsScreenViewProps;
}): JSX.Element {
  const refresh = useRefreshAction(() => props.population);
  return (
    <Page
      purpose="history"
      route="synthetic-population-events"
      trail={panelCrumbs([{ name: <Trans>Events</Trans> }])}
      actions={refresh()}
    >
      <SyntheticPopulationEventsTable
        events={props.population.events}
        subject="population"
        capped={props.population.capped}
        onOpenUser={props.population.onOpenUser}
        loading={props.population.loading}
        failed={props.population.failed}
        onRetry={() => props.population.onRefresh()}
      />
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/events`, presentational: what the
 * Synthetic Population recorded, newest first and timed to the second, each
 * with the Synthetic User and worker it belongs to. The count says whether
 * older events exist unseen; a row opens what the event recorded and leads
 * to its Synthetic User. Its loading, refreshing, failed (first read, or a
 * later one that keeps the rows and says they may be out of date), empty
 * and denied states are distinct. `SyntheticPopulationEventsScreen` wires it.
 */
export function SyntheticPopulationEventsScreenView(
  props: SyntheticPopulationEventsScreenViewProps
): JSX.Element {
  return (
    <Show when={props.denial} fallback={<EventsScreen population={props} />}>
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
