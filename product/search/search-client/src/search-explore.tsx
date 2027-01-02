import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';

type SearchExplore = () => JSX.Element;

const SearchExploreContext = defineContext<SearchExplore>('SearchExplore');

export const SearchExploreProvider = SearchExploreContext.Provider;

export function useSearchExplore(): SearchExplore | undefined {
  return SearchExploreContext.useOptional() ?? undefined;
}
