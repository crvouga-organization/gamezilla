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
  /** The read returned as many events as it may: older ones exist unseen. */
  readonly capped?: boolean | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onRefresh: () => void;
};

function EventsScreen(props: {
  readonly population: SyntheticUserEventsScreenViewProps;
}): JSX.Element {
  const refresh = useRefreshAction(() => props.population);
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
        subject="user"
        capped={props.population.capped}
        loading={props.population.loading}
        failed={props.population.failed}
        onRetry={() => props.population.onRefresh()}
      />
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/:id/events`, presentational: what one
 * Synthetic User recorded, newest first and timed to the second, each with
 * the worker it ran on. The count says whether older events exist unseen; a
 * row opens what the event recorded. Its loading, refreshing, failed (first
 * read, or a later one that keeps the rows and says they may be out of
 * date), empty and denied states are distinct. `SyntheticUserEventsScreen` wires it.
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
