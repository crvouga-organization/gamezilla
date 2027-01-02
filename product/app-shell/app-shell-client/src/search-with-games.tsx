import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useLocalIdentity } from '@product/app-root-client/identity-context';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { GamesFoundView } from '@product/quick-play-client/games-found-view';
import {
  type SearchExplore,
  SearchExploreProvider,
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

const ExploreHub = deferredComponent(() => import('./explore-hub'), {
  fallback: () => (
    <Loading scope="section" caption={<Trans>Loading games…</Trans>} />
  ),
});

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

const exploreHub: SearchExplore = () => () => <ExploreHub />;

export default function SearchWithGames(): JSX.Element {
  const owner = untrack(useLocalIdentity().userId);
  return (
    <SearchGamesProvider value={playableGames}>
      <SearchExploreProvider value={exploreHub}>
        <SearchHistoryOwner value={owner}>
          <SearchScreen />
        </SearchHistoryOwner>
      </SearchExploreProvider>
    </SearchGamesProvider>
  );
}
