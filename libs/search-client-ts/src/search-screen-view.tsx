import { searchResultPhase } from '@libs/search-shared-ts/search-result-phase';
import type { GameFound } from '@libs/spaces-client-ts/game-search';
import { GamesFoundView } from '@libs/spaces-client-ts/games-found-view';
import type { QuickPlayKind } from '@libs/spaces-client-ts/space-routes';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Directory } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Records, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Alert,
  Empty,
  Failure,
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Match, Show, Loading as Suspense, Switch } from 'solid-js';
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
  readonly retry?: (() => void) | undefined;
};

export type SearchScreenViewProps = {
  /** The text in the search field, as typed. */
  readonly query: string;
  /** Completed searches, newest first; shown while the field is empty. */
  readonly recentQueries: readonly string[];
  /** The games the typed text names, shown ahead of people. */
  readonly games?: readonly GameFound[] | undefined;
  readonly onPlayGame?:
    | ((game: string, kind: QuickPlayKind) => void)
    | undefined;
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
   * What another sub adds to the desktop column, above the search's own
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
  readonly onRetry?: (() => void) | undefined;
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
  readonly onRetry?: (() => void) | undefined;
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
          subject="time-control"
          title={<Trans>Too many searches</Trans>}
          body={<Trans>Wait a minute. This search will try again.</Trans>}
          dataSet={{ testid: 'search-rate-limited' }}
        />
      }
    >
      <Alert severity="info" dataSet={{ testid: 'search-rate-limited' }}>
        <Trans>
          Too many searches. Please wait a minute; this search will retry
          automatically.
        </Trans>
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
      subject="search"
      title={<Trans>Search needs a connection</Trans>}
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
  readonly onRetry?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Records purpose="search">
      <Failure
        read="absent"
        scope="section"
        title={<Trans>Search could not be completed</Trans>}
        retry={() => props.onRetry?.()}
        dataSet={{ testid: 'search-failed' }}
      />
    </Records>
  );
}

function SearchResultsBody(
  props: SearchResultsProps & { readonly searching?: boolean }
): JSX.Element {
  const { t } = useLingui();
  return (
    <>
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
          retry={() => props.onRetry?.()}
          dataSet={{ testid: 'search-stale' }}
        />
      </Show>
      <Show when={props.searching}>
        <Loading
          scope="operation"
          label={t`Searching…`}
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
    </>
  );
}

function SearchNobody(props: { readonly answered: boolean }): JSX.Element {
  return (
    <Show
      when={props.answered}
      fallback={
        <Empty
          scope="page"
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
        <Narrative purpose="annotation">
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
  const phaseState = () =>
    resolveSearchPhaseState({
      search: props.search,
      onRetry: props.onRetry,
    });
  const phase = () => phaseState().phase;
  return (
    <Switch>
      <Match when={phase() === 'needs-connection'}>
        <SearchNeedsConnection failed={props.search.failed} />
      </Match>
      <Match when={phase() === 'failed'}>
        <SearchFailed onRetry={() => phaseState().onRetry?.()} />
      </Match>
      <Match when={phase() === 'searching' && hasResults()}>
        <SearchResultsBody
          query={props.query}
          search={props.search}
          renderUserRow={props.renderUserRow}
          searching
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
      <Match when={phase() === 'results'}>
        <SearchResultsBody
          query={props.query}
          search={props.search}
          renderUserRow={props.renderUserRow}
          onRetry={phaseState().onRetry}
        />
      </Match>
    </Switch>
  );
}

function SearchResults(props: SearchResultsProps): JSX.Element {
  return (
    <>
      <Show when={props.search.rateLimited}>
        <SearchRateLimited hasResults={props.search.results.length > 0} />
      </Show>
      <Show when={!props.search.rateLimited || props.search.results.length > 0}>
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
    'recentQueries' | 'suggestions' | 'onSelectRecent' | 'onClearRecent'
  >
): JSX.Element {
  return (
    <Records purpose="search">
      <Show
        when={props.recentQueries.length > 0}
        fallback={
          <Section purpose="suggestions">
            <Empty
              scope="section"
              subject="search"
              title={<Trans>Find your friends</Trans>}
              body={
                <Trans>
                  Search by username, location, or play style to add someone and
                  play.
                </Trans>
              }
            />
            {props.suggestions}
          </Section>
        }
      >
        <SearchRecentQueries
          queries={props.recentQueries}
          onSelect={(query) => props.onSelectRecent(query)}
          onClear={() => props.onClearRecent()}
        />
        {props.suggestions}
      </Show>
    </Records>
  );
}

/**
 * `/search`, presentational: the search field, recent searches or the idle
 * invitation while it is empty, and for a typed query the games it names,
 * one press from playing, then people: its searching, results, nobody-found,
 * offline, failed and denied states.
 * On a desktop a column beside the results holds what another sub adds
 * (friend requests waiting) over how finding people works; a phone has the
 * same requests as an entry under the field instead.
 * `SearchScreen` wires the debounced search, history and permission.
 */
export function SearchScreenView(props: SearchScreenViewProps): JSX.Element {
  const { t } = useLingui();
  void SearchResultsList.preload();
  const trimmed = () => props.query.trim();
  const showRecent = () => trimmed().length === 0;
  const games = () => props.games ?? [];

  return (
    <Directory
      route="search"
      trail={[{ name: t`Search` }]}
      context={<SearchAside extra={props.aside} />}
      tools={
        <>
          <Field
            meaning="search"
            name="people-search"
            value={props.query}
            onEdit={(query) => props.onQueryChange(query)}
            placeholder={t`Find a game or a person`}
            accessibleName={t`Search games and people`}
            initial
            dataSet={{ testid: Handles.searchInput, sensitive: 'true' }}
          />
        </>
      }
      pendingRequests={props.requests}
    >
      <Show when={showRecent()}>
        <SearchIdle
          recentQueries={props.recentQueries}
          suggestions={props.suggestions}
          onSelectRecent={props.onSelectRecent}
          onClearRecent={props.onClearRecent}
        />
      </Show>
      <Show when={!showRecent()}>
        <GamesFoundView
          found={games()}
          onPlay={(game, kind) => props.onPlayGame?.(game, kind)}
        />
      </Show>
      <Show when={!showRecent() ? props.denial : undefined}>
        {(denial) => <Restriction denial={denial()} />}
      </Show>
      <Show when={!showRecent() && props.denial === undefined}>
        <SearchResults
          query={trimmed()}
          answered={games().length > 0}
          search={props.search}
          renderUserRow={props.renderUserRow}
          onRetry={() => (props.onRetry ?? props.search.retry)?.()}
        />
      </Show>
    </Directory>
  );
}
