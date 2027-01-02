import {
  deferredComponent,
  expectSoon,
} from '@platform/async-client/deferred-component';
import { createSteadyRenderEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import {
  Records,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alert,
  Empty,
  Failure,
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { searchResultPhase } from '@product/search-shared/search-result-phase';
import { Handles } from '@product/test-ids-shared/handles';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import type { JSX } from '@solidjs/web';
import {
  children,
  createMemo,
  Match,
  Show,
  Loading as Suspense,
  Switch,
} from 'solid-js';
import { SearchRecentQueries } from './search-recent-queries';
import type { HistoryStatus } from './use-search-history';

const SearchResultsList = deferredComponent(
  () => import('./search-results-list'),
  'SearchResultsList'
);

type PeopleSearchState = {
  readonly searching: boolean;
  readonly denied?: boolean;
  readonly needsConnection: boolean;
  readonly failed: boolean;
  readonly rateLimited?: boolean;
  readonly results: readonly UserSearchResult[];
  readonly retry?: (() => Promise<unknown>) | undefined;
};

export type SearchScreenViewProps = {
  /** The text in the search field, as typed. */
  readonly query: string;
  /** Completed searches, newest first; shown while the field is empty. */
  readonly recentQueries: readonly string[];
  readonly recentStatus?: HistoryStatus | undefined;
  /** People and spaces to explore, ahead of recent searches while the field is empty. */
  readonly explore?: JSX.Element | undefined;
  readonly search: PeopleSearchState;
  /** Set when the person may not search people; shown once they type. */
  readonly denial?: DenialView | undefined;
  /**
   * One result's row content, such as a person with friend pills. `query`
   * is the typed search, so the row can emphasise where it matched.
   */
  readonly renderUserRow: (
    user: UserSearchResult,
    query: string
  ) => JSX.Element;
  readonly onQueryChange: (query: string) => void;
  readonly onSelectRecent: (query: string) => void;
  readonly onClearRecent: () => void;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
};

type SearchResultsProps = {
  readonly query: string;
  readonly search: PeopleSearchState;
  readonly renderUserRow: (
    user: UserSearchResult,
    query: string
  ) => JSX.Element;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
};

function SearchRateLimited(props: {
  readonly hasResults: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.hasResults}
      fallback={
        <Empty
          scope="page"
          announce
          subject="time-control"
          title={<Trans>Too many searches</Trans>}
          body={<Trans>Wait a minute. This search will try again.</Trans>}
          dataSet={{ testid: 'search-rate-limited' }}
        />
      }
    >
      <Alert severity="info" dataSet={{ testid: 'search-rate-limited' }}>
        <Trans>People search is paused. We’ll try again in a minute.</Trans>
      </Alert>
    </Show>
  );
}

function SearchNeedsConnection(props: {
  readonly failed: boolean;
}): JSX.Element {
  return (
    <Empty
      scope="page"
      announce
      subject="search"
      title={<Trans>Connect to search for people</Trans>}
      body={
        <Show
          when={props.failed}
          fallback={
            <Trans>
              You're offline. Your search will run when the connection returns.
            </Trans>
          }
        >
          <Trans>
            We couldn't reach the server. Search again once you're back online.
          </Trans>
        </Show>
      }
      dataSet={{ testid: Handles.searchNeedsConnection }}
    />
  );
}

function SearchFailed(props: {
  readonly onRetry?: (() => Promise<unknown>) | undefined;
}): JSX.Element {
  return (
    <Failure
      read="absent"
      scope="section"
      title={<Trans>Couldn’t search for people</Trans>}
      retry={() => Promise.resolve(props.onRetry?.())}
      dataSet={{ testid: 'search-failed' }}
    />
  );
}

function SearchResultsBody(
  props: SearchResultsProps & { readonly searching?: boolean }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="collection">
      <Show when={props.search.needsConnection}>
        <Alert
          cause="offline"
          dataSet={{ testid: Handles.searchOfflineResults }}
        >
          <Trans>Showing saved results. Connect to search everyone.</Trans>
        </Alert>
      </Show>
      <Show
        when={
          props.search.failed &&
          !props.search.needsConnection &&
          !props.search.rateLimited &&
          !props.searching
        }
      >
        <Failure
          read="outdated"
          scope="section"
          retry={() => Promise.resolve(props.onRetry?.())}
          dataSet={{ testid: 'search-stale' }}
        />
      </Show>
      <Show when={props.searching}>
        <Loading
          scope="operation"
          label={t`Searching for people…`}
          dataSet={{ testid: Handles.searchLoading }}
        />
      </Show>
      <Suspense fallback={<Loading scope="page" />}>
        <SearchResultsList
          results={props.search.results}
          query={props.query.trim()}
          renderUserRow={props.renderUserRow}
        />
      </Suspense>
    </Section>
  );
}

function SearchNobody(): JSX.Element {
  return (
    <Empty
      scope="page"
      announce
      subject="search"
      title={<Trans>Nobody found</Trans>}
      body={<Trans>Try another username.</Trans>}
      dataSet={{ testid: Handles.searchEmpty }}
    />
  );
}

export function resolveSearchPhaseState(
  input: Pick<SearchResultsProps, 'search' | 'onRetry'>
) {
  const phase = input.search.denied
    ? 'denied'
    : searchResultPhase({
        searching: input.search.searching,
        needsConnection: input.search.needsConnection,
        failed: input.search.failed,
        resultCount: input.search.results.length,
      });
  const onRetry = input.onRetry ?? input.search.retry;
  return { phase, onRetry };
}

function SearchPhaseContent(props: SearchResultsProps): JSX.Element {
  const { t } = useLingui();
  const hasResults = () => props.search.results.length > 0;
  const phaseState = createMemo(() => resolveSearchPhaseState(props));
  const phase = () => phaseState().phase;
  return (
    <Switch>
      <Match when={phase() === 'denied'}>
        <Alert severity="info" dataSet={{ testid: Handles.searchDenied }}>
          <Trans>People search is unavailable right now.</Trans>
        </Alert>
      </Match>
      <Match when={phase() === 'needs-connection'}>
        <SearchNeedsConnection failed={props.search.failed} />
      </Match>
      <Match when={phase() === 'failed'}>
        <SearchFailed onRetry={phaseState().onRetry} />
      </Match>
      <Match when={hasResults()}>
        <SearchResultsBody
          query={props.query}
          search={props.search}
          renderUserRow={props.renderUserRow}
          searching={phase() === 'searching'}
          onRetry={phaseState().onRetry}
        />
      </Match>
      <Match when={phase() === 'searching'}>
        <Loading
          scope="page"
          caption={t`Searching…`}
          dataSet={{ testid: Handles.searchLoading }}
        />
      </Match>
      <Match when={phase() === 'empty'}>
        <SearchNobody />
      </Match>
    </Switch>
  );
}

function SearchResults(props: SearchResultsProps): JSX.Element {
  const paused = () =>
    props.search.rateLimited && !props.search.needsConnection;
  return (
    <>
      <Show when={paused()}>
        <SearchRateLimited hasResults={props.search.results.length > 0} />
      </Show>
      <Show when={!paused() || props.search.results.length > 0}>
        <SearchPhaseContent
          query={props.query}
          search={props.search}
          renderUserRow={props.renderUserRow}
          onRetry={props.onRetry}
        />
      </Show>
    </>
  );
}

function SearchIdle(
  props: Pick<
    SearchScreenViewProps,
    | 'explore'
    | 'recentQueries'
    | 'recentStatus'
    | 'onSelectRecent'
    | 'onClearRecent'
  >
): JSX.Element {
  const hasRecent = () =>
    props.recentQueries.length > 0 || props.recentStatus !== undefined;
  return (
    <Records purpose="search">
      {props.explore}
      <Show when={hasRecent()}>
        <SearchRecentQueries
          queries={props.recentQueries}
          status={props.recentStatus}
          onSelect={(query) => props.onSelectRecent(query)}
          onClear={() => props.onClearRecent()}
        />
      </Show>
    </Records>
  );
}

export function SearchScreenView(props: SearchScreenViewProps): JSX.Element {
  const { t } = useLingui();
  expectSoon(SearchResultsList.preload);
  const trimmed = () => props.query.trim();
  const showRecent = () => trimmed().length === 0;
  const explore = children(() => props.explore);
  createSteadyRenderEffect(explore, () => undefined);

  return (
    <Directory
      route="search"
      trail={[{ name: t`Explore` }]}
      tools={
        <Field
          meaning="search"
          name="people-search"
          value={props.query}
          onEdit={(query) => props.onQueryChange(query)}
          placeholder={t`Search people`}
          accessibleName={t`Search people`}
          labelledByHeading
          initial
          dataSet={{ testid: Handles.searchInput, sensitive: 'true' }}
        />
      }
    >
      <Show when={showRecent()}>
        <SearchIdle
          explore={explore()}
          recentQueries={props.recentQueries}
          recentStatus={props.recentStatus}
          onSelectRecent={props.onSelectRecent}
          onClearRecent={props.onClearRecent}
        />
      </Show>
      <Show when={!showRecent()}>
        <Records purpose="search">
          <Show when={props.denial}>
            {(denial) => <Restriction denial={denial()} scope="page" />}
          </Show>
          <Show when={props.denial === undefined}>
            <SearchResults
              query={trimmed()}
              search={props.search}
              renderUserRow={props.renderUserRow}
              onRetry={props.onRetry}
            />
          </Show>
        </Records>
      </Show>
    </Directory>
  );
}
