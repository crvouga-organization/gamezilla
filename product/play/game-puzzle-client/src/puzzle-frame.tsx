import { createSteadyEffect } from '@platform/clock-client/steady';
import { useGameScreen } from '@product/spaces-client/use-game-screen';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import type { PuzzleFeedClient } from './puzzle-feed-client';
import { PuzzleGameProvider } from './puzzle-feed-game-context';
import { PuzzleFeedProvider } from './puzzle-feed-provider';
import { PuzzleStatsReturnContext } from './puzzle-stats-return';
import { ReconcilePuzzleResult } from './reconcile-puzzle-result';
import { useLinkedPuzzle } from './use-linked-puzzle';
import { useIsPuzzleDriver } from './use-puzzle-space-role';

function LinkedPuzzle(): JSX.Element {
  const linked = useLinkedPuzzle();
  const isDriver = useIsPuzzleDriver();
  const gameScreen = useGameScreen();
  createSteadyEffect(
    () => {
      const target = linked()?.screen;
      return isDriver() && gameScreen.screen() !== target ? target : undefined;
    },
    (target) => {
      if (target) untrack(() => gameScreen.show(target));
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
    <PuzzleGameProvider
      gameId={props.gameId}
      client={props.puzzleFeed}
      fallback={null}
    >
      <ReconcilePuzzleResult />
    </PuzzleGameProvider>
  );
}
