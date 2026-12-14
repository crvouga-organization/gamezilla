import type {
  SyntheticPopulationDirectoryPage,
  SyntheticPopulationOverview,
} from '@libs/synthetic-population-shared-ts/population-views';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type BatchTask,
  type Fact,
  type NoResults,
  type Pages,
  Register,
  retrieval,
} from '@pkgs/ui-records-client-ts/register';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import {
  type EveryCommand,
  EverySyntheticUserDialogs,
} from './every-synthetic-user-controls';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { panelCrumbs, useRefreshAction } from './synthetic-population-frame';
import { useSyntheticUserColumns } from './synthetic-user-columns';

export type SyntheticUsersScreenViewProps = {
  /** Set when the person may not open the panel; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** The search as typed. */
  readonly search: string;
  readonly onSearch: (value: string) => void;
  /** The page last read; kept in view while the next one loads or fails. */
  readonly page: SyntheticPopulationDirectoryPage | undefined;
  /** A page is being read. */
  readonly loading: boolean;
  /** The last read failed; its retry reads again. */
  readonly failed: boolean;
  readonly onRetry: () => void;
  /** Which page is on screen, counting from 1. */
  readonly pageNumber: number;
  /** Given when there is an earlier page. */
  readonly onPrevious?: (() => void) | undefined;
  /** Given when there is a later page. */
  readonly onNext?: (() => void) | undefined;
  /** The population's counts, for the facts above the rows. */
  readonly overview: SyntheticPopulationOverview | undefined;
  /** Rows open their Synthetic User's control panel. */
  readonly canInspect: boolean;
  readonly onOpenUser: (id: string) => void;
  /** Pausing or resuming every Synthetic User is confirmed first. */
  readonly canControl: boolean;
  /** Why a person who may not control is refused, when they try. */
  readonly controlDenial?: DenialView | undefined;
  readonly onCommandAll: (command: EveryCommand) => Promise<void>;
};

function useFacts(props: SyntheticUsersScreenViewProps): () => readonly Fact[] {
  const { t } = useLingui();
  return () => {
    const overview = props.overview;
    if (overview === undefined) return [];
    return [
      {
        label: t`Desired synthetic population`,
        value: String(overview.config.desired),
        testId: 'synthetic-population-desired-value',
      },
      { label: t`Online`, value: String(overview.online) },
      { label: t`Playing`, value: String(overview.playing) },
      { label: t`Matchmaking`, value: String(overview.matchmaking) },
      { label: t`Recovering`, value: String(overview.recovering) },
    ];
  };
}

function usePaging(
  props: SyntheticUsersScreenViewProps
): () => Pages | undefined {
  const { t } = useLingui();
  return () => {
    if (props.onPrevious === undefined && props.onNext === undefined)
      return undefined;
    const number = String(props.pageNumber);
    return {
      label: t`Page ${number}`,
      onPrevious: props.onPrevious,
      onNext: props.onNext,
    };
  };
}

type SyntheticUsersRegisterProps = SyntheticUsersScreenViewProps & {
  readonly onAsk: (command: EveryCommand) => void;
};

function useEveryUserActions(
  onAsk: (command: EveryCommand) => void
): readonly BatchTask[] {
  const { t } = useLingui();
  return [
    {
      label: t`Pause every Synthetic User`,
      task: 'pause',
      run: () => onAsk('pause-all'),
      testId: 'synthetic-population-pause-all',
    },
    {
      label: t`Resume every Synthetic User`,
      task: 'resume',
      run: () => onAsk('resume-all'),
      testId: 'synthetic-population-resume-all',
    },
  ];
}

function useEmptyUsers(): (search: string) => NoResults {
  const { t } = useLingui();
  return (search) =>
    search.trim() === ''
      ? {
          title: t`No Synthetic Users yet`,
          body: t`They appear here once workers start them, up to the desired synthetic population.`,
        }
      : {
          title: t`No Synthetic Users match that search`,
          body: t`Check the name, activity, region or worker, or clear the search.`,
        };
}

function SyntheticUsersRegister(
  props: SyntheticUsersRegisterProps
): JSX.Element {
  const { t } = useLingui();
  const columns = useSyntheticUserColumns();
  const facts = useFacts(props);
  const paging = usePaging(props);
  const actions = useEveryUserActions(props.onAsk);
  const emptyFor = useEmptyUsers();
  const count = () => {
    const shown = String(props.page?.users.length ?? 0);
    return props.page === undefined ? undefined : t`${shown} on this page`;
  };
  return (
    <Register
      label={t`Synthetic Users`}
      count={count()}
      schema={columns()}
      records={props.page?.users}
      identify={(user) => user.id}
      inspect={
        props.canInspect ? (user) => props.onOpenUser(user.id) : undefined
      }
      inspectLabel={(user) => {
        const name = user.username;
        return t`Open ${name}'s control panel`;
      }}
      search={{
        value: props.search,
        onChange: (value) => props.onSearch(value),
        label: t`Find Synthetic Users`,
        placeholder: t`Name, activity, region or worker`,
        testId: 'synthetic-population-search',
      }}
      tasks={actions}
      facts={facts()}
      read={retrieval({
        pending: props.loading,
        label: t`Reading Synthetic Users…`,
        failure: props.failed
          ? {
              title: t`Synthetic Users could not be loaded.`,
              body: t`Check your connection and try again.`,
              onRetry: () => props.onRetry(),
            }
          : undefined,
      })}
      empty={emptyFor(props.search)}
      paging={paging()}
      testId="synthetic-population-user"
    />
  );
}

function SyntheticUsersTable(props: {
  readonly population: SyntheticUsersScreenViewProps;
}): JSX.Element {
  const refresh = useRefreshAction({
    get loading() {
      return props.population.loading;
    },
    onRefresh: () => props.population.onRetry(),
  });
  const [asking, setAsking] = createSignal<EveryCommand | null>(null);
  return (
    <Page
      purpose="directory"
      route="synthetic-users"
      trail={panelCrumbs([{ name: <Trans>Synthetic Users</Trans> }])}
      actions={refresh()}
    >
      <SyntheticUsersRegister
        denial={props.population.denial}
        search={props.population.search}
        onSearch={props.population.onSearch}
        page={props.population.page}
        loading={props.population.loading}
        failed={props.population.failed}
        onRetry={props.population.onRetry}
        pageNumber={props.population.pageNumber}
        onPrevious={props.population.onPrevious}
        onNext={props.population.onNext}
        overview={props.population.overview}
        canInspect={props.population.canInspect}
        onOpenUser={props.population.onOpenUser}
        canControl={props.population.canControl}
        controlDenial={props.population.controlDenial}
        onCommandAll={props.population.onCommandAll}
        onAsk={(command) => setAsking(command)}
      />
      <EverySyntheticUserDialogs
        asking={asking()}
        onClose={() => setAsking(null)}
        canControl={props.population.canControl}
        denial={props.population.controlDenial}
        command={props.population.onCommandAll}
      />
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/directory`, presentational: every
 * Synthetic User as a table. The population's counts sit above the rows;
 * search, paging, and pausing or resuming every Synthetic User (each a
 * confirmation, or the reason a person may not) belong to the table. A row
 * opens that Synthetic User's control panel. Its loading, refreshing,
 * failed, empty and denied states are distinct. `SyntheticUsersScreen`
 * wires it.
 */
export function SyntheticUsersScreenView(
  props: SyntheticUsersScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<SyntheticUsersTable population={props} />}
    >
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
