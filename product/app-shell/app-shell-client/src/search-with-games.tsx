import { deferredComponent } from '@platform/async-client/deferred-component';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { GamesFoundView } from '@product/quick-play-client/games-found-view';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
import {
  type SearchGames,
  SearchGamesProvider,
} from '@product/search-client/search-games';
import { SearchScreen } from '@product/search-client/search-screen';
import {
  type QuickPlay,
  useQuickPlay,
} from '@product/spaces-client/use-quick-play';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';

const BrowseGames = deferredComponent(
  () => import('@product/quick-play-client/browse-games'),
  'BrowseGames',
  { fallback: () => null }
);

export function useGamesNamed(
  query: Accessor<string>,
  play: QuickPlay['play']
): Accessor<JSX.Element | undefined> {
  const games = useQuickPlayGames();
  const browsing = createMemo(
    () => query().trim() === '' && games().length > 0
  );
  const found = useGamesFound(query);
  const named = createMemo(() => found().length > 0);
  return createMemo(() => {
    if (browsing()) return <BrowseGames games={games()} onPlay={play} />;
    return named() ? (
      <GamesFoundView found={found()} onPlay={play} />
    ) : undefined;
  });
}

const playableGames: SearchGames = (query) =>
  useGamesNamed(query, useQuickPlay().play);

const MyGames = deferredComponent(() => import('./search-my-games'));

/** `/search` in the app: a game by that name comes before people. */
export default function SearchWithGames(): JSX.Element {
  const [personal, show] = createSignal(false);
  return (
    <SearchGamesProvider value={playableGames}>
      <Show
        when={personal()}
        fallback={<SearchScreen onHistory={() => show(true)} />}
      >
        <MyGames onBack={() => show(false)} />
      </Show>
    </SearchGamesProvider>
  );
}
