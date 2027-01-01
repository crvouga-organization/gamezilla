import { useLingui } from '@platform/lingui-solid-client/macro';
import { type Accessor, createMemo } from 'solid-js';
import {
  type QuickPlayGame,
  startsAs,
  useQuickPlayGames,
} from './quick-play-games';
import type { QuickPlayKind } from './quick-play-kind';

const SHOWN = 4;
const SHORTEST_QUERY = 2;

export type GameFound = {
  readonly game: QuickPlayGame;
  readonly starts: QuickPlayKind;
};

function wordsOf(text: string): readonly string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');
}

function begins(words: readonly string[], typed: readonly string[]): boolean {
  return typed.every((part) => words.some((word) => word.startsWith(part)));
}

function namedModes(game: QuickPlayGame, query: readonly string[]) {
  const words = wordsOf(`${game.name} ${game.alsoCalled}`);
  if (begins(words, query)) return [game];
  return (
    game.variants?.filter((variant) =>
      begins(wordsOf(`${variant.name} ${variant.alsoCalled}`), query)
    ) ?? []
  );
}

function gamesFound(
  query: string,
  games: readonly QuickPlayGame[],
  puzzleName: string
): readonly GameFound[] {
  const typed = wordsOf(query);
  if (typed.join('').length < SHORTEST_QUERY) return [];
  const puzzleWord = wordsOf(puzzleName)[0] ?? '';
  const asksPuzzle = (part: string): boolean =>
    part.length > SHORTEST_QUERY &&
    (puzzleWord.startsWith(part) || part.startsWith(puzzleWord));
  const puzzle = puzzleWord !== '' && typed.some(asksPuzzle);
  const named = puzzle ? typed.filter((part) => !asksPuzzle(part)) : typed;
  return games
    .flatMap((game) => namedModes(game, named))
    .flatMap((game) => {
      const starts = puzzle
        ? game.kinds.find((kind) => kind === 'puzzle')
        : startsAs(game, 'computer');
      return starts === undefined || starts === null ? [] : [{ game, starts }];
    })
    .slice(0, SHOWN);
}

export function useGamesFound(
  query: Accessor<string>
): Accessor<readonly GameFound[]> {
  const { t } = useLingui();
  const games = useQuickPlayGames();
  return createMemo(() => gamesFound(query(), games(), t`puzzle`));
}
