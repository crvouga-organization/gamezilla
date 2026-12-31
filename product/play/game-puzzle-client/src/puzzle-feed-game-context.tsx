import { createSteadyEffect } from '@platform/clock-client/steady';
import { defineContext } from '@platform/solid-context-client/define-context';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';
import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { PuzzleFeedClient } from './puzzle-feed-client';

export type PuzzleGameScope = {
  readonly gameId: string;
  readonly namespace: string;
  readonly game: PuzzleGame;
  readonly client: PuzzleFeedClient;
};

const PuzzleGameContext = defineContext<PuzzleGameScope>('PuzzleGame');

function readPuzzleGameScope(
  turnGames: ReturnType<typeof useTurnGames>,
  gameId: string,
  client: PuzzleFeedClient
): PuzzleGameScope | undefined {
  if (turnGames.games.length === 0) return undefined;
  const puzzles = turnGames.capability(gameId, 'puzzles');
  if (puzzles === undefined)
    throw new Error(`${gameId}: the game offers no puzzles`);
  const rules = turnGames.turnsForPosition(turnGames.byId(gameId).initial());
  if (rules === undefined)
    throw new Error(`${gameId}: puzzles require turn rules`);
  return {
    gameId,
    namespace: puzzles.namespace,
    game: { rules, puzzles },
    client,
  };
}

/**
 * Every puzzle screen of one game reads it: the registered game `gameId`,
 * which must offer puzzles, and the puzzleFeed part of its client.
 * Games can arrive after the space is already on screen, so this waits
 * while the catalog is still empty instead of treating that as a missing
 * puzzle capability.
 */
export function PuzzleGameProvider(props: {
  readonly gameId: string;
  readonly client: PuzzleFeedClient;
  readonly children: JSX.Element;
  readonly fallback?: JSX.Element;
}): JSX.Element {
  const turnGames = useTurnGames();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const scope = createMemo(() =>
    readPuzzleGameScope(turnGames, props.gameId, props.client)
  );
  createSteadyEffect(
    () => turnGames.games.length === 0,
    (waiting) => {
      if (waiting) ensureGamesLoaded();
    }
  );
  return (
    <Show
      when={scope()}
      keyed
      fallback={props.fallback ?? <Loading scope="page" />}
    >
      {(ready) => (
        <PuzzleGameContext.Provider value={ready}>
          {props.children}
        </PuzzleGameContext.Provider>
      )}
    </Show>
  );
}

export function usePuzzleGame(): PuzzleGameScope {
  return PuzzleGameContext.use();
}
