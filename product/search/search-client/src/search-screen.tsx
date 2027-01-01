import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  useDebouncedUserSearchEffect,
  useUserSearchDenial,
} from '@product/user-search-client/use-user-search';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { useSearchGames } from './search-games';
import { useSearchResultSlots } from './search-result-slots';
import { SearchScreenView } from './search-screen-view';
import { SearchUserResultRow } from './search-user-result-row';
import { useSearchHistory } from './use-search-history';

/** `/search`: wires `SearchScreenView` to the games, debounced people search and history. */
export function SearchScreen(props: { onHistory?: () => void }): JSX.Element {
  const history = useSearchHistory();
  const active = useScreenActive();
  const [query, setQuery] = createSignal('');
  const state = useDebouncedUserSearchEffect(
    () => (active() ? query() : ''),
    history.touch
  );
  const denial = useUserSearchDenial();
  const slots = useSearchResultSlots();
  const games = useSearchGames(query);
  return (
    <SearchScreenView
      onHistory={props.onHistory}
      aside={slots.aside?.()}
      requests={slots.requests?.()}
      suggestions={slots.suggestions?.()}
      query={query()}
      recentQueries={history.queries}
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
