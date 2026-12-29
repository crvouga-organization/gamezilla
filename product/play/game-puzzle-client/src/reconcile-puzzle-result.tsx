import { useLogger } from '@platform/logger-client/solid';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import { useMyId } from '@product/auth-client/use-current-user';
import { PuzzlePlayAttr } from '@product/game-puzzle-shared/play-attr';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import { puzzleNamespaceOf } from '@product/game-puzzle-shared/puzzle-namespace';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { usePuzzleGame } from './puzzle-feed-game-context';
import {
  usePuzzleEntity,
  usePuzzleInteractions,
  usePuzzleOutcomeAwaited,
} from './puzzle-feed-play-queries';
import { missingPuzzleMoves } from './recover-puzzle-moves';
import { usePuzzleInteractionWrites } from './use-puzzle-interaction-writes';
import { usePuzzleResultRecorder } from './use-puzzle-result-recorder';

export function ReconcilePuzzleResult(): null {
  const myId = useMyId();
  const { namespace, game } = usePuzzleGame();
  const layout = puzzleLineLayout(game.puzzles);
  const line = useSpaceRoomSelector(PuzzlePlayAttr.line.from);
  const furthest = useSpaceRoomSelector(PuzzlePlayAttr.furthestSolveIdx.from);
  const log = useLogger('puzzle-feed-result');
  const puzzleId = useSpaceRoomSelector(
    (state) => PuzzlePlayAttr.puzzleId.from(state) ?? ''
  );
  const result = useSpaceRoomSelector((state) => ({
    owner: PuzzleResultAttr.owner.from(state),
    attempt: PuzzleResultAttr.attempt.from(state),
    outcome: PuzzleResultAttr.outcome.from(state),
    score: PuzzleResultAttr.score.from(state),
  }));
  const solveIdx = useSpaceRoomSelector(PuzzlePlayAttr.solveIdx.from);
  const followedLine = useSpaceRoomSelector(PuzzlePlayAttr.line.from);
  const entity = usePuzzleEntity(puzzleId);
  const interactions = usePuzzleInteractions(puzzleId);
  const outcomeAwaited = usePuzzleOutcomeAwaited(() => result().attempt);
  const writes = usePuzzleInteractionWrites({
    puzzleId,
    puzzleRating: () => entity.rating,
    puzzleRatingDeviation: () => entity.ratingDeviation,
    solveIdx,
    attemptKey: () => result().attempt,
    followedLine,
    missingMoves: () =>
      missingPuzzleMoves({
        puzzleId: puzzleId(),
        interactions: interactions.rows(),
        line: line(),
        furthest: furthest(),
        layout,
      }),
  });
  usePuzzleResultRecorder({
    myId,
    recorder: {
      puzzleId,
      interactionsReady: () => interactions.ready() && entity.fen.length > 0,
      canRecord: () =>
        outcomeAwaited() &&
        result().owner === myId() &&
        puzzleNamespaceOf(puzzleId()) === namespace,
      result,
    },
    finalize: writes.finalizePlay,
    reportFailure: (error: unknown) =>
      log.error('puzzle result write failed', { puzzleId: puzzleId(), error }),
  });
  return null;
}
