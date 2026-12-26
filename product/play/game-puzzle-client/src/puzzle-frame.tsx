import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { LINKED_PUZZLE_PARAM } from '@product/game-puzzle-shared/puzzle-link';
import { useGameScreen } from '@product/spaces-client/use-game-screen';
import type { JSX } from '@solidjs/web';
import { createEffect, untrack } from 'solid-js';
import type { PuzzleFeedClient } from './puzzle-feed-client';
import { PuzzleGameProvider } from './puzzle-feed-game-context';
import { PuzzleFeedProvider } from './puzzle-feed-provider';
import { PUZZLE_SCREEN } from './puzzle-screens';
import { PuzzleStatsReturnContext } from './puzzle-stats-return';
import { ReconcilePuzzleResult } from './reconcile-puzzle-result';
import { useIsPuzzleDriver } from './use-puzzle-space-role';

function LinkedPuzzle(): JSX.Element {
  const params = useLocalSearchParams<{ puzzle?: string | undefined }>();
  const isDriver = useIsPuzzleDriver();
  const gameScreen = useGameScreen();
  createEffect(
    () =>
      params()[LINKED_PUZZLE_PARAM] !== undefined &&
      isDriver() &&
      gameScreen.screen() !== PUZZLE_SCREEN.puzzleFeed,
    (elsewhere) => {
      if (elsewhere) untrack(() => gameScreen.show(PUZZLE_SCREEN.puzzleFeed));
    }
  );
  return null;
}

/**
 * Every screen of a game offering puzzles reads the game's puzzle feed and
 * honours a puzzle link (the platform wraps the game's own frame in it).
 */
export function PuzzleFrame(props: {
  readonly gameId: string;
  readonly puzzleFeed: PuzzleFeedClient;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <PuzzleGameProvider gameId={props.gameId} client={props.puzzleFeed}>
      <PuzzleFeedProvider>
        <PuzzleStatsReturnContext.Provider value={{ place: null }}>
          <LinkedPuzzle />
          {props.children}
        </PuzzleStatsReturnContext.Provider>
      </PuzzleFeedProvider>
    </PuzzleGameProvider>
  );
}

/**
 * A result belongs to the account even while it views stats or settings:
 * mounted for the whole space session of a game offering puzzles.
 */
export function PuzzleSessionEffects(props: {
  readonly gameId: string;
  readonly puzzleFeed: PuzzleFeedClient;
}): JSX.Element {
  return (
    <PuzzleGameProvider gameId={props.gameId} client={props.puzzleFeed}>
      <ReconcilePuzzleResult />
    </PuzzleGameProvider>
  );
}
