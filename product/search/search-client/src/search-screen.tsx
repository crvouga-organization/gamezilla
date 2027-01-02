import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  useUserSearchDenial,
  useUserSearchField,
} from '@product/user-search-client/use-user-search';
import type { JSX } from '@solidjs/web';
import { useSearchExplore, useSearchGames } from './search-games';
import { SearchScreenView } from './search-screen-view';
import { SearchUserResultRow } from './search-user-result-row';
import { useSearchHistory } from './use-search-history';

/** `/search`: Explore hub combining discoverable spaces, games, people search, and recent history. */
export function SearchScreen(): JSX.Element {
  const history = useSearchHistory();
  const active = useScreenActive();
  const { query, setQuery, state } = useUserSearchField(active, history.touch);
  const denial = useUserSearchDenial();
  const games = useSearchGames(query);
  const explore = useSearchExplore();
  return (
    <SearchScreenView
      query={query()}
      recentQueries={history.queries}
      recentStatus={history.status}
      games={games()}
      explore={explore()}
      search={state}
      denial={state.canSearch ? undefined : denial()}
      renderUserRow={(user, query) => (
        <SearchUserResultRow user={user} query={query} />
      )}
      onQueryChange={setQuery}
      onSelectRecent={setQuery}
      onClearRecent={history.clear}
      onRetry={state.retry}
    />
  );
}
