import type { HintStage } from '@libs/game-puzzle-shared-ts/hint-stage';
import type { PuzzlePlayStatus } from '@libs/game-puzzle-shared-ts/play-attr';
import { PUZZLE_PLAY_STATUS } from '@libs/game-puzzle-shared-ts/play-attr';
import {
  ClearPuzzlePlay,
  RequestPuzzleHint,
  ResetPuzzlePlay,
  RevealPuzzleSolution,
  ShowPuzzleSolution,
  SkipPuzzlePlay,
} from '@libs/game-puzzle-shared-ts/play-messages';
import { usePermissions } from '@libs/permissions-client-ts/use-permissions';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { useSpaceRoomDispatch } from '@libs/spaces-client-ts/use-space-room-selector';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { type Accessor, createSignal } from 'solid-js';

export function isUnfinishedPuzzleStatus(
  status: PuzzlePlayStatus | 'loading'
): boolean {
  return (
    status === PUZZLE_PLAY_STATUS.solving || status === PUZZLE_PLAY_STATUS.wrong
  );
}

export function isFinishedPuzzleStatus(
  status: PuzzlePlayStatus | 'loading'
): boolean {
  return (
    status === PUZZLE_PLAY_STATUS.solved ||
    status === PUZZLE_PLAY_STATUS.revealed ||
    status === PUZZLE_PLAY_STATUS.skipped ||
    status === PUZZLE_PLAY_STATUS.invalid
  );
}

type HandlersArgs = {
  puzzleId: Accessor<string>;
  status: Accessor<PuzzlePlayStatus | 'loading'>;
  hintStage: Accessor<HintStage>;
  showIdea: () => boolean;
  onMoveRaw: (action: string) => void;
  setLastAction: (action: string) => void;
  appendUsedHint: () => Promise<void>;
  onRequestNext: () => void;
};

function useHintSolutionHandlers(args: {
  hintStage: Accessor<HintStage>;
  showIdea: () => boolean;
  appendUsedHint: () => Promise<void>;
}): {
  onHint: () => void;
  onSolution: () => void;
  hintDenial: Accessor<Decision | null>;
  dismissHintDenial: () => void;
} {
  const dispatch = useSpaceRoomDispatch();
  const cues = useGameCuePort();
  const permissions = usePermissions();
  const [hintDenial, setHintDenial] = createSignal<Decision | null>(null);

  const onHint = (): void => {
    const hintStage = args.hintStage();
    if (hintStage === 'none' && args.showIdea()) {
      cues.play('puzzle-hint');
      return;
    }
    if (hintStage === 'none') {
      const decision = permissions.can(ACTION.puzzleHintUse);
      if (!decision.allowed) {
        setHintDenial(decision);
        return;
      }
      cues.play('puzzle-hint');
      dispatch(RequestPuzzleHint({}));
      void args.appendUsedHint();
      return;
    }
    cues.play('puzzle-hint');
    if (hintStage === 'highlight') {
      dispatch(RevealPuzzleSolution({}));
      return;
    }
    dispatch(ShowPuzzleSolution({}));
  };

  const onSolution = (): void => {
    dispatch(ShowPuzzleSolution({}));
  };

  return {
    onHint,
    onSolution,
    hintDenial,
    dismissHintDenial: () => setHintDenial(null),
  };
}

export function usePuzzlePlayerHandlers(args: HandlersArgs): {
  onMove: (action: string) => void;
  onHint: () => void;
  onSolution: () => void;
  onRetry: () => void;
  onSkip: () => void;
  onNext: () => void;
  hintDenial: Accessor<Decision | null>;
  dismissHintDenial: () => void;
} {
  const dispatch = useSpaceRoomDispatch();
  const { onHint, onSolution, hintDenial, dismissHintDenial } =
    useHintSolutionHandlers({
      hintStage: args.hintStage,
      showIdea: args.showIdea,
      appendUsedHint: args.appendUsedHint,
    });

  const onMove = (action: string): void => {
    args.setLastAction(action);
    args.onMoveRaw(action);
  };

  const onRetry = (): void => {
    dispatch(ResetPuzzlePlay({}));
  };

  const onSkip = (): void => {
    if (!isUnfinishedPuzzleStatus(args.status())) return;
    dispatch(SkipPuzzlePlay({}));
  };

  const nextRequestedForRef: { current: string | null } = { current: null };
  const onNext = (): void => {
    if (!isFinishedPuzzleStatus(args.status())) return;
    if (nextRequestedForRef.current === args.puzzleId()) return;
    nextRequestedForRef.current = args.puzzleId();
    dispatch(ClearPuzzlePlay({}));
    args.onRequestNext();
  };

  return {
    onMove,
    onHint,
    onSolution,
    onRetry,
    onSkip,
    onNext,
    hintDenial,
    dismissHintDenial,
  };
}
