import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { changePuzzleAttemptMutation } from './change-attempt-mutation';
import { choosePuzzleContinuationMutation } from './choose-attempt-position-mutation';
import { restartPuzzleAttemptMutation } from './restart-attempt-mutation';
import { startPuzzleAttemptMutation } from './start-attempt-mutation';
import { startPuzzlePlaytestMutation } from './start-playtest-mutation';

export function createAttemptMutations(catalog: PuzzlePacksCatalog) {
  return [
    startPuzzleAttemptMutation(catalog),
    startPuzzlePlaytestMutation(catalog),
    changePuzzleAttemptMutation(catalog),
    restartPuzzleAttemptMutation(catalog),
    choosePuzzleContinuationMutation,
  ] as const;
}
