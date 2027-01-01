import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { useSearchDraft } from '@product/user-search-client/search-draft';
import {
  useDebouncedUserSearchEffect,
  useUserSearchDenial,
} from '@product/user-search-client/use-user-search';
import type { JSX } from '@solidjs/web';
import { useSearchGames } from './search-games';
import { SearchScreenView } from './search-screen-view';
import { SearchUserResultRow } from './search-user-result-row';
import { useSearchHistory } from './use-search-history';

/** `/search`: wires `SearchScreenView` to the games, debounced people search and history. */
export function SearchScreen(): JSX.Element {
  const history = useSearchHistory();
  const active = useScreenActive();
  const [query, setQuery] = useSearchDraft();
  const state = useDebouncedUserSearchEffect(
    () => (active() ? query() : ''),
    history.touch
  );
  const denial = useUserSearchDenial();
  const games = useSearchGames(query);
  return (
    <SearchScreenView
      query={query()}
      recentQueries={history.queries}
      recentStatus={history.status}
      games={games()}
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
