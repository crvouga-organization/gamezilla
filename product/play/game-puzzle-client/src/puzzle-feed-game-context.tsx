import { defineContext } from '@platform/solid-context-client/define-context';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import type { PuzzleFeedClient } from './puzzle-feed-client';

export type PuzzleGameScope = {
  readonly gameId: string;
  readonly namespace: string;
  readonly game: PuzzleGame;
  readonly client: PuzzleFeedClient;
};

const PuzzleGameContext = defineContext<PuzzleGameScope>('PuzzleGame');

/**
 * Every puzzle screen of one game reads it: the registered game `gameId`,
 * which must offer puzzles, and the puzzleFeed part of its client.
 */
export function PuzzleGameProvider(props: {
  readonly gameId: string;
  readonly client: PuzzleFeedClient;
  readonly children: JSX.Element;
}): JSX.Element {
  const turnGames = useTurnGames();
  const scope = untrack((): PuzzleGameScope => {
    const puzzles = turnGames.capability(props.gameId, 'puzzles');
    if (puzzles === undefined)
      throw new Error(`${props.gameId}: the game offers no puzzles`);
    const rules = turnGames.turnsForPosition(
      turnGames.byId(props.gameId).initial()
    );
    if (rules === undefined)
      throw new Error(`${props.gameId}: puzzles require turn rules`);
    return {
      gameId: props.gameId,
      namespace: puzzles.namespace,
      game: { rules, puzzles },
      client: props.client,
    };
  });
  return (
    <PuzzleGameContext.Provider value={scope}>
      {props.children}
    </PuzzleGameContext.Provider>
  );
}

export function usePuzzleGame(): PuzzleGameScope {
  return PuzzleGameContext.use();
}
