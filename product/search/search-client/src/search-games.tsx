import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

export type SearchGames = (
  query: Accessor<string>
) => Accessor<JSX.Element | undefined>;

export type SearchExplore = () => Accessor<JSX.Element | undefined>;

const SearchGamesContext = defineContext<SearchGames>('SearchGames');
const SearchExploreContext = defineContext<SearchExplore>('SearchExplore');

export const SearchGamesProvider = SearchGamesContext.Provider;
export const SearchExploreProvider = SearchExploreContext.Provider;

const noGames: SearchGames = () => () => undefined;
const noExplore: SearchExplore = () => () => undefined;

export function useSearchGames(
  query: Accessor<string>
): Accessor<JSX.Element | undefined> {
  const games = SearchGamesContext.useOptional() ?? noGames;
  return games(query);
}

export function useSearchExplore(): Accessor<JSX.Element | undefined> {
  const explore = SearchExploreContext.useOptional() ?? noExplore;
  return explore();
}
