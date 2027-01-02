import { deferredComponent } from '@platform/async-client/deferred-component';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { createSearchClient } from '@product/search-client/create-sub-client';
import { SearchExploreProvider } from '@product/search-client/search-games';
import { SEARCH_HARNESS_SLICE } from '@product/search-harness/search-harness-slice';
import { RecommendedSpacesSection } from '@product/spaces-client/recommended-spaces-section';
import { openSpaceDetail } from '@product/spaces-client/space-routes';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import type { JSX } from '@solidjs/web';

const SearchRoute = deferredComponent(
  () => import('@product/search-client/search')
);

function ExploreSpaces(): JSX.Element {
  const router = useRouter();
  return (
    <RecommendedSpacesSection
      onJoinSpace={(spaceId) => openSpaceDetail(router, spaceId)}
    />
  );
}

function SearchWithSpaces(): JSX.Element {
  return (
    <SearchExploreProvider value={() => () => <ExploreSpaces />}>
      <SearchRoute />
    </SearchExploreProvider>
  );
}

/** Explore as the app composes it, with public spaces and without games. */
export const SEARCH_WITH_SPACES_SLICE: HarnessSlice = {
  ...SEARCH_HARNESS_SLICE,
  client: createSearchClient(
    Object.assign(SearchWithSpaces, { preload: SearchRoute.preload })
  ),
};
