import { useLocalIdentity } from '@product/app-root-client/identity-context';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { GamesFoundView } from '@product/quick-play-client/games-found-view';
import {
  type SearchGames,
  SearchGamesProvider,
} from '@product/search-client/search-games';
import { SearchScreen } from '@product/search-client/search-screen';
import { SearchHistoryOwner } from '@product/search-client/use-search-history';
import {
  type QuickPlay,
  useQuickPlay,
} from '@product/spaces-client/use-quick-play';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, untrack } from 'solid-js';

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

export default function SearchWithGames(): JSX.Element {
  const owner = untrack(useLocalIdentity().userId);
  return (
    <SearchGamesProvider value={playableGames}>
      <SearchHistoryOwner value={owner}>
        <SearchScreen />
      </SearchHistoryOwner>
    </SearchGamesProvider>
  );
}
