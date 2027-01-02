import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  useUserSearchDenial,
  useUserSearchField,
} from '@product/user-search-client/use-user-search';
import type { JSX } from '@solidjs/web';
import { useSearchExplore } from './search-explore';
import { SearchScreenView } from './search-screen-view';
import { SearchUserResultRow } from './search-user-result-row';
import { useSearchHistory } from './use-search-history';

/** `/search`: find people by name, or explore friends and who they know. */
export function SearchScreen(): JSX.Element {
  const history = useSearchHistory();
  const active = useScreenActive();
  const { query, setQuery, state } = useUserSearchField(active, history.touch);
  const denial = useUserSearchDenial();
  const explore = useSearchExplore();
  return (
    <SearchScreenView
      query={query()}
      recentQueries={history.queries}
      recentStatus={history.status}
      explore={explore?.()}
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
