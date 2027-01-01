import { deferredComponent } from '@platform/async-client/deferred-component';
import { PrimaryJourney } from '@platform/ui-semantic-client/semantic-section';
import { useLocalIdentity } from '@product/app-root-client/identity-context';
import type { GameFilter } from '@product/quick-play-client/browse-games';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { GamesFoundView } from '@product/quick-play-client/games-found-view';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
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
import {
  type Accessor,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';

const BrowseGames = deferredComponent(
  () => import('@product/quick-play-client/browse-games'),
  'BrowseGames',
  { fallback: () => null }
);

export function useGamesNamed(
  query: Accessor<string>,
  play: QuickPlay['play'],
  find?: QuickPlay['find']
): Accessor<JSX.Element | undefined> {
  const games = useQuickPlayGames();
  const [mode, choose] = createSignal<GameFilter>('all');
  const filtered = createMemo(() => mode() !== 'all');
  const browsing = createMemo(
    () => query().trim() === '' && games().length > 0
  );
  const found = useGamesFound(query);
  const named = createMemo(() => found().length > 0);
  return createMemo(() => {
    if (browsing())
      return (
        <BrowseGames
          games={games()}
          selection={[mode, choose]}
          onPlay={play}
          onFind={find}
        />
      );
    if (!named()) return;
    return filtered() ? (
      <BrowseGames
        games={games()}
        selection={[mode, choose]}
        named={found()}
        onPlay={play}
        onFind={find}
      />
    ) : (
      <GamesFoundView found={found()} onPlay={play} />
    );
  });
}

const playableGames: SearchGames = (query) => {
  const { play, find } = useQuickPlay();
  return useGamesNamed(query, play, find);
};

const MyGames = deferredComponent(() => import('./search-my-games'));

/** `/search` in the app: a game by that name comes before people. */
export default function SearchWithGames(): JSX.Element {
  const owner = untrack(useLocalIdentity().userId);
  const [personal, show] = createSignal(false);
  return (
    <SearchGamesProvider value={playableGames}>
      <PrimaryJourney
        purpose="retained-pane"
        paneId="search-results"
        active={() => !personal()}
      >
        <SearchHistoryOwner value={owner}>
          <SearchScreen onHistory={() => show(true)} />
        </SearchHistoryOwner>
      </PrimaryJourney>
      <Show when={personal()}>
        <MyGames onBack={() => show(false)} />
      </Show>
    </SearchGamesProvider>
  );
}
