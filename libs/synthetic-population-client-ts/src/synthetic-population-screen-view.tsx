import type { SyntheticPopulationOverview } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Failure, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { panelCrumbs, useRefreshAction } from './synthetic-population-frame';
import { PopulationState } from './synthetic-population-summary';
import {
  useHealthTally,
  workerRows,
} from './synthetic-population-workers-screen-view';
import { Since } from './synthetic-user-labels';

export type SyntheticPopulationDestination =
  | 'directory'
  | 'workers'
  | 'events'
  | 'settings';

export type SyntheticPopulationScreenViewProps = {
  /** Set when the person may not open the panel; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** The overview last read; kept in view while the next read runs. */
  readonly overview: SyntheticPopulationOverview | undefined;
  readonly loading: boolean;
  /** The last read failed; the links stay and a retry reads again. */
  readonly failed: boolean;
  /** Offers the population settings form. */
  readonly canConfigure: boolean;
  readonly onRefresh: () => void;
  readonly onOpen: (destination: SyntheticPopulationDestination) => void;
};

type Hub = { readonly population: SyntheticPopulationScreenViewProps };

function ReadFailed(props: Hub): JSX.Element {
  return (
    <Failure
      scope="section"
      title={
        props.population.overview === undefined ? (
          <Trans>The Synthetic Population could not be read.</Trans>
        ) : (
          <Trans>The Synthetic Population is not updating.</Trans>
        )
      }
      body={
        props.population.overview === undefined ? (
          <Trans>
            Its lists can still be opened. Check your connection and try again.
          </Trans>
        ) : (
          <Trans>
            What is shown may be out of date. Check your connection and try
            again.
          </Trans>
        )
      }
      retry={{ onClick: () => props.population.onRefresh() }}
    />
  );
}

function PopulationGlance(props: Hub): JSX.Element {
  return (
    <>
      <Show when={props.population.failed}>
        <ReadFailed population={props.population} />
      </Show>
      <Show
        when={props.population.overview}
        fallback={
          <Show when={props.population.loading}>
            <Loading
              scope="section"
              caption={<Trans>Reading the Synthetic Population…</Trans>}
            />
          </Show>
        }
      >
        {(overview) => (
          <PopulationState
            overview={overview()}
            stale={props.population.failed}
          />
        )}
      </Show>
    </>
  );
}

function useLiveDescriptions(props: Hub) {
  const { t } = useLingui();
  const tally = useHealthTally();
  const latest = () =>
    props.population.overview?.events.reduce<
      SyntheticPopulationOverview['events'][number] | undefined
    >(
      (newest, event) =>
        newest === undefined ||
        Date.parse(event.created_at) > Date.parse(newest.created_at)
          ? event
          : newest,
      undefined
    );
  return {
    workers: (): string =>
      props.population.overview === undefined
        ? t`The Synthetic Population Workers that run them, and their health`
        : tally(workerRows(props.population.overview)),
    events: (): JSX.Element => (
      <Show
        when={latest()}
        fallback={t`What the Synthetic Population recorded, newest first`}
      >
        {(event) => (
          <Trans>
            Latest: {event().event}, <Since at={event().created_at} />
          </Trans>
        )}
      </Show>
    ),
  };
}

function SyntheticPopulationHub(props: Hub): JSX.Element {
  const { t } = useLingui();
  const refresh = useRefreshAction(props.population);
  const live = useLiveDescriptions(props);
  return (
    <Page
      purpose="settings"
      route="synthetic-population"
      trail={panelCrumbs([])}
      actions={refresh()}
    >
      <PopulationGlance population={props.population} />
      <Collection scope="topic" title={<Trans>Activity</Trans>}>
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
          description={live.workers()}
          run={() => props.population.onOpen('workers')}
          dataSet={{ testid: 'synthetic-population-open-workers' }}
        />
        <Entry
          behavior="open"
          topic="eventLog"
          title={t`Events`}
          description={live.events()}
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
 * Population panel's hub. It answers "is the population all right?" before
 * it links onward: one line says how many Synthetic Users are wanted, how
 * many are online, what they are doing and how fresh that is; the Workers
 * row counts them by health, the ones needing attention first; the Events
 * row names the latest event and its age. Then the ways on: the Synthetic
 * Users, the workers and the recorded events (each a list of its own) and,
 * for those who may configure it, the population settings form. The links
 * never wait on the read: while it runs or after it failed they keep their
 * plain descriptions, and a failed read says so with a retry. Its denied
 * state replaces it. `SyntheticPopulationScreen` wires it.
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
