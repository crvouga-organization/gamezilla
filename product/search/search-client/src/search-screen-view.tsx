import {
  deferredComponent,
  expectSoon,
} from '@platform/async-client/deferred-component';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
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
import { createMemo, Match, Show, Loading as Suspense, Switch } from 'solid-js';
import { SearchRecentQueries } from './search-recent-queries';

const SearchResultsList = deferredComponent(
  () => import('./search-results-list'),
  'SearchResultsList'
);

type PeopleSearchState = {
  readonly searching: boolean;
  readonly needsConnection: boolean;
  readonly failed: boolean;
  readonly rateLimited?: boolean;
  readonly results: readonly UserSearchResult[];
  readonly retry?: (() => Promise<unknown>) | undefined;
};

export type SearchScreenViewProps = {
  readonly onHistory?: (() => void) | undefined;
  /** The text in the search field, as typed. */
  readonly query: string;
  /** Completed searches, newest first; shown while the field is empty. */
  readonly recentQueries: readonly string[];
  /**
   * Browse games while idle, then show matching games ahead of people.
   * Absent when the text names no game or the app has no games.
   */
  readonly games?: JSX.Element | undefined;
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
  /**
   * What another sub adds to the desktop column, below the search's own
   * note on how to find people (such as friend requests waiting).
   */
  readonly aside?: JSX.Element | undefined;
  /**
   * What another sub puts under the search field on a phone, which has no
   * desktop column (such as an entry to the friend requests waiting).
   */
  readonly requests?: JSX.Element | undefined;
  /**
   * People another sub suggests before anything is typed (people you may
   * know), under the recent searches or the idle invitation.
   */
  readonly suggestions?: JSX.Element | undefined;
  readonly onQueryChange: (query: string) => void;
  readonly onSelectRecent: (query: string) => void;
  readonly onClearRecent: () => void;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
};

type SearchResultsProps = {
  readonly query: string;
  /** Games already answer this search, so nobody found is only a note. */
  readonly answered?: boolean | undefined;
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
  readonly answered: boolean;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.answered}
      fallback={
        <Failure
          read="absent"
          scope="section"
          title={<Trans>Couldn’t search for people</Trans>}
          retry={() => Promise.resolve(props.onRetry?.())}
          dataSet={{ testid: 'search-failed' }}
        />
      }
    >
      <Alert
        severity="error"
        action={{
          label: <Trans>Try again</Trans>,
          run: () => void props.onRetry?.(),
        }}
        dataSet={{ testid: 'search-failed' }}
      >
        <Trans>Couldn’t search for people.</Trans>
      </Alert>
    </Show>
  );
}

function SearchResultsBody(
  props: SearchResultsProps & { readonly searching?: boolean }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="collection">
      <Show when={props.answered}>
        <Heading purpose="section">
          <Trans>People</Trans>
        </Heading>
      </Show>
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

function SearchNobody(props: { readonly answered: boolean }): JSX.Element {
  return (
    <Show
      when={props.answered}
      fallback={
        <Empty
          scope="page"
          announce
          subject="search"
          title={<Trans>No people found</Trans>}
          body={
            <Trans>
              Check the spelling or try another username, location, or play
              style.
            </Trans>
          }
          dataSet={{ testid: Handles.searchEmpty }}
        />
      }
    >
      <Section purpose="unit" testId={Handles.searchEmpty}>
        <Narrative purpose="annotation" update="event">
          <Trans>No people by that name.</Trans>
        </Narrative>
      </Section>
    </Show>
  );
}

export function resolveSearchPhaseState(
  input: Pick<SearchResultsProps, 'search' | 'onRetry'>
) {
  const phase = searchResultPhase({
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
      <Match when={phase() === 'needs-connection' && props.answered}>
        <Alert
          cause="offline"
          dataSet={{ testid: Handles.searchNeedsConnection }}
        >
          <Trans>Connect to search for people.</Trans>
        </Alert>
      </Match>
      <Match when={phase() === 'needs-connection'}>
        <SearchNeedsConnection failed={props.search.failed} />
      </Match>
      <Match when={phase() === 'failed'}>
        <SearchFailed
          answered={props.answered === true}
          onRetry={phaseState().onRetry}
        />
      </Match>
      <Match when={hasResults()}>
        <SearchResultsBody
          query={props.query}
          answered={props.answered}
          search={props.search}
          renderUserRow={props.renderUserRow}
          searching={phase() === 'searching'}
          onRetry={phaseState().onRetry}
        />
      </Match>
      <Match when={phase() === 'searching' && props.answered}>
        <Loading
          scope="operation"
          label={t`Searching for people…`}
          dataSet={{ testid: Handles.searchLoading }}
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
        <SearchNobody answered={props.answered === true} />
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
        <SearchRateLimited
          hasResults={
            props.answered === true || props.search.results.length > 0
          }
        />
      </Show>
      <Show when={!paused() || props.search.results.length > 0}>
        <SearchPhaseContent
          query={props.query}
          answered={props.answered}
          search={props.search}
          renderUserRow={props.renderUserRow}
          onRetry={props.onRetry}
        />
      </Show>
    </>
  );
}

function SearchHowTo(): JSX.Element {
  return (
    <Section purpose="introduction">
      <Heading purpose="section">
        <Trans>How to find people</Trans>
      </Heading>
      <Narrative purpose="annotation">
        <Trans>
          Search by username, user ID, or public profile details like location
          and play style. Partial names and close spellings work too.
        </Trans>
      </Narrative>
      <Narrative purpose="annotation">
        <Trans>
          Add them as a friend, then invite them to a space to play together.
        </Trans>
      </Narrative>
    </Section>
  );
}

function SearchAside(props: {
  readonly extra: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Section purpose="directory">
      <SearchHowTo />
      {props.extra}
    </Section>
  );
}

function SearchIdle(
  props: Pick<
    SearchScreenViewProps,
    | 'recentQueries'
    | 'suggestions'
    | 'games'
    | 'onSelectRecent'
    | 'onClearRecent'
  >
): JSX.Element {
  const { t } = useLingui();
  const puzzle = () => t`puzzle`;
  return (
    <Records purpose="search">
      <Show
        when={props.recentQueries.length > 0}
        fallback={
          <Show when={props.games === undefined}>
            <Section purpose="suggestions">
              <Empty
                scope="section"
                subject="search"
                title={<Trans>Play a game or find a friend</Trans>}
                body={
                  <Trans>
                    Enter a game title, try “{puzzle()}”, or look for friends by
                    username or location.
                  </Trans>
                }
              />
            </Section>
          </Show>
        }
      >
        <SearchRecentQueries
          queries={props.recentQueries}
          onSelect={(query) => props.onSelectRecent(query)}
          onClear={() => props.onClearRecent()}
        />
      </Show>
      {props.games}
      {props.suggestions}
    </Records>
  );
}

function SearchTools(
  props: Pick<SearchScreenViewProps, 'query' | 'onHistory' | 'onQueryChange'>
) {
  const { t } = useLingui();
  return (
    <>
      <Field
        meaning="search"
        name="people-search"
        value={props.query}
        onEdit={(query) => props.onQueryChange(query)}
        placeholder={t`Game title or username`}
        accessibleName={t`Search games and people`}
        initial
        dataSet={{ testid: Handles.searchInput, sensitive: 'true' }}
      />
      <Show when={props.onHistory}>
        {(open) => (
          <Action
            scope="task"
            purpose="support"
            label={t`My games and stats`}
            run={() => open()()}
            dataSet={{ testid: 'open-personal-history' }}
          />
        )}
      </Show>
    </>
  );
}

/** Find people by username and open their profiles. */
export function SearchScreenView(props: SearchScreenViewProps): JSX.Element {
  const { t } = useLingui();
  expectSoon(SearchResultsList.preload);
  const trimmed = () => props.query.trim();
  const showRecent = () => trimmed().length === 0;
  const games = createMemo(() => props.games);

  return (
    <Directory
      route="search"
      trail={[{ name: t`Search` }]}
      context={<SearchAside extra={props.aside} />}
      tools={
        <SearchTools
          query={props.query}
          onHistory={props.onHistory}
          onQueryChange={props.onQueryChange}
        />
      }
      pendingRequests={props.requests}
    >
      <Show when={showRecent()}>
        <SearchIdle
          games={games()}
          recentQueries={props.recentQueries}
          suggestions={props.suggestions}
          onSelectRecent={props.onSelectRecent}
          onClearRecent={props.onClearRecent}
        />
      </Show>
      <Show when={!showRecent()}>
        <Records purpose="search">
          {games()}
          <Show when={props.denial}>
            {(denial) => (
              <Restriction
                denial={denial()}
                scope={games() === undefined ? 'page' : 'task'}
              />
            )}
          </Show>
          <Show when={props.denial === undefined}>
            <SearchResults
              query={trimmed()}
              answered={games() !== undefined}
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
