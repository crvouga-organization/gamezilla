import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

export type SearchGames = (
  query: Accessor<string>
) => Accessor<JSX.Element | undefined>;

const SearchGamesContext = defineContext<SearchGames>('SearchGames');

export const SearchGamesProvider = SearchGamesContext.Provider;

const noGames: SearchGames = () => () => undefined;

export function useSearchGames(
  query: Accessor<string>
): Accessor<JSX.Element | undefined> {
  const games = SearchGamesContext.useOptional() ?? noGames;
  return games(query);
}
