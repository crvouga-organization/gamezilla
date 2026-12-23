import { useGamesFound } from '@libs/quick-play-client-ts/game-search';
import { GamesFoundView } from '@libs/quick-play-client-ts/games-found-view';
import {
  type SearchGames,
  SearchGamesProvider,
} from '@libs/search-client-ts/search-games';
import { SearchScreen } from '@libs/search-client-ts/search-screen';
import {
  type QuickPlay,
  useQuickPlay,
} from '@libs/spaces-client-ts/use-quick-play';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';

export function useGamesNamed(
  query: Accessor<string>,
  play: QuickPlay['play']
): Accessor<JSX.Element | undefined> {
  const found = useGamesFound(query);
  const named = createMemo(() => found().length > 0);
  return createMemo(() =>
    named() ? <GamesFoundView found={found()} onPlay={play} /> : undefined
  );
}

const playableGames: SearchGames = (query) =>
  useGamesNamed(query, useQuickPlay().play);

/** `/search` in the app: a game by that name comes before people. */
export default function SearchWithGames(): JSX.Element {
  return (
    <SearchGamesProvider value={playableGames}>
      <SearchScreen />
    </SearchGamesProvider>
  );
}
