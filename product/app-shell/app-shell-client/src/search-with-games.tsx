import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useLocalIdentity } from '@product/app-root-client/identity-context';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { GamesFoundView } from '@product/quick-play-client/games-found-view';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
import {
  type SearchExplore,
  SearchExploreProvider,
  type SearchGames,
  SearchGamesProvider,
} from '@product/search-client/search-games';
import { SearchScreen } from '@product/search-client/search-screen';
import { SearchHistoryOwner } from '@product/search-client/use-search-history';
import { openSpaceDetail } from '@product/spaces-client/space-routes';
import { preloadSpaceEntry } from '@product/spaces-client/space-screen-module';
import {
  type QuickPlay,
  useQuickPlay,
} from '@product/spaces-client/use-quick-play';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show, untrack } from 'solid-js';

const ExploreGames = deferredComponent(
  () => import('@product/spaces-client/lobby-games'),
  {
    fallback: () => (
      <Loading scope="section" caption={<Trans>Loading games…</Trans>} />
    ),
  }
);

const ExploreSpaces = deferredComponent(
  () => import('@product/spaces-client/recommended-spaces-section'),
  'RecommendedSpacesSection',
  { fallback: () => <Loading scope="section" /> }
);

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

function ExploreHub(): JSX.Element {
  const router = useRouter();
  const games = useQuickPlayGames();
  const openSpace = (spaceId: string): void => {
    void preloadSpaceEntry();
    openSpaceDetail(router, spaceId);
  };
  return (
    <Section purpose="directory">
      <Section purpose="collection">
        <Heading purpose="section">
          <Trans>Spaces</Trans>
        </Heading>
        <ExploreSpaces onJoinSpace={openSpace} />
      </Section>
      <Show when={games().length > 0}>
        <Section purpose="collection">
          <Heading purpose="section">
            <Trans>Games</Trans>
          </Heading>
          <ExploreGames games={games()} />
        </Section>
      </Show>
    </Section>
  );
}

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
