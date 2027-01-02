import { deferredComponent } from '@platform/async-client/deferred-component';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useLocalIdentity } from '@product/app-root-client/identity-context';
import { SearchExploreProvider } from '@product/search-client/search-explore';
import { SearchScreen } from '@product/search-client/search-screen';
import { SearchHistoryOwner } from '@product/search-client/use-search-history';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';

const ExplorePeople = deferredComponent(
  () => import('./explore-people'),
  'ExplorePeople',
  { fallback: () => <Loading scope="page" /> }
);

const explore = () => <ExplorePeople />;

/** `/search`: friends, people you may know and the spaces they are in. */
export default function ExploreScreen(): JSX.Element {
  const owner = untrack(useLocalIdentity().userId);
  return (
    <SearchExploreProvider value={explore}>
      <SearchHistoryOwner value={owner}>
        <SearchScreen />
      </SearchHistoryOwner>
    </SearchExploreProvider>
  );
}
