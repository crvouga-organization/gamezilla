import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import type {
  OpponentStagerInput,
  OpponentStagerSnapshot,
} from '@product/game-puzzle-shared/opponent-stager';
import { createPuzzleOpponentStager } from '@product/game-puzzle-shared/opponent-stager';
import { type Accessor, onCleanup, untrack } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';

export type PuzzleOpponentMoveStage = OpponentStagerSnapshot;

export function usePuzzleOpponentMoveStage(
  args: Accessor<OpponentStagerInput>
): Accessor<PuzzleOpponentMoveStage> {
  const timers = useTimers();
  const { game } = usePuzzleGame();
  const stager = createPuzzleOpponentStager(timers, game, untrack(args));
  onCleanup(() => stager.dispose());

  createSteadyEffect(args, (input) => {
    stager.update(input);
  });

  return createSubscriptionSignal(stager);
}
