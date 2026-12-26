import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { PuzzlePlayAttr } from '@product/game-puzzle-shared/play-attr';
import { SubmitPuzzleMove } from '@product/game-puzzle-shared/play-messages';
import {
  nextSolutionAction,
  projectBoardPosition,
  projectSolveStatus,
} from '@product/game-puzzle-shared/solve-projection';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import { lineLength } from '@product/game-puzzle-shared/step';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleOpponentMoveStage } from './use-puzzle-opponent-move-stage';

function usePuzzlePlayRoomSelectors() {
  const roomStatus = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const roomPuzzleId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const startPosition = useSpaceRoomSelector(PuzzlePlayAttr.position.from);
  const displayPosition = useSpaceRoomSelector(
    PuzzlePlayAttr.displayPosition.from
  );
  const layoutKey = useSpaceRoomSelector(PuzzlePlayAttr.layoutKey.from);
  const orientation = useSpaceRoomSelector(PuzzlePlayAttr.solverSide.from);
  const solveIdx = useSpaceRoomSelector(PuzzlePlayAttr.solveIdx.from);
  const furthestSolveIdx = useSpaceRoomSelector(
    PuzzlePlayAttr.furthestSolveIdx.from
  );
  const roomMoves = useSpaceRoomSelector(PuzzlePlayAttr.line.from);
  const wrongMark = useSpaceRoomSelector(PuzzlePlayAttr.wrongMark.from);
  const hintFrom = useSpaceRoomSelector(PuzzlePlayAttr.hintFrom.from);
  const hintTo = useSpaceRoomSelector(PuzzlePlayAttr.hintTo.from);
  const solutionRevealedRaw = useSpaceRoomSelector(
    PuzzlePlayAttr.solutionRevealed.from
  );
  return {
    roomStatus,
    roomPuzzleId,
    startPosition,
    displayPosition,
    layoutKey,
    orientation,
    solveIdx,
    furthestSolveIdx,
    roomMoves,
    wrongAction: useSpaceRoomSelector(PuzzlePlayAttr.wrongAction.from),
    wrongMark,
    hintFrom,
    hintTo,
    solutionRevealed: () => solutionRevealedRaw() > 0,
  };
}

type PuzzlePlayRoom = ReturnType<typeof usePuzzlePlayRoomSelectors>;

function useOpponentStage(args: {
  readonly puzzleId: Accessor<string>;
  readonly room: PuzzlePlayRoom;
  readonly status: Accessor<SolveStatus>;
}) {
  const { room, status } = args;
  return usePuzzleOpponentMoveStage(
    createMemo(() => ({
      puzzleId: args.puzzleId(),
      startPosition: room.startPosition(),
      moves: room.roomMoves(),
      displayPosition: status() === 'loading' ? null : room.displayPosition(),
      solveIdx: room.solveIdx(),
      furthestSolveIdx: room.furthestSolveIdx(),
      status: status(),
    }))
  );
}

function useNextAction(
  room: PuzzlePlayRoom,
  status: Accessor<SolveStatus>
): Accessor<string | null> {
  return createMemo(() =>
    nextSolutionAction({
      status: status(),
      moves: room.roomMoves(),
      solveIdx: room.solveIdx(),
    })
  );
}

function useBoardPosition(args: {
  readonly game: ReturnType<typeof usePuzzleGame>['game'];
  readonly room: PuzzlePlayRoom;
  readonly status: Accessor<SolveStatus>;
  readonly displayPosition: Accessor<string | null>;
}): Accessor<string | null> {
  const { game, room, status, displayPosition } = args;
  return createMemo(() =>
    projectBoardPosition(game, {
      status: status(),
      position: displayPosition(),
      wrongAction: room.wrongAction(),
    })
  );
}

export function usePuzzleSolver(args: { puzzleId: Accessor<string> }): {
  displayPosition: Accessor<string | null>;
  boardPosition: Accessor<string | null>;
  layoutKey: Accessor<number>;
  status: Accessor<SolveStatus>;
  orientation: Accessor<GameSide>;
  onMove: (action: string) => void;
  solveIdx: Accessor<number>;
  furthestSolveIdx: Accessor<number>;
  totalTokens: Accessor<number>;
  wrongAction: Accessor<string | null>;
  wrongMark: Accessor<string | null>;
  hintFrom: Accessor<string | null>;
  hintTo: Accessor<string | null>;
  nextAction: Accessor<string | null>;
  solutionRevealed: Accessor<boolean>;
  opponentAnimating: Accessor<boolean>;
} {
  const dispatch = useSpaceRoomDispatch();
  const room = usePuzzlePlayRoomSelectors();
  const { game } = usePuzzleGame();

  const onMove = (action: string): void => {
    dispatch(SubmitPuzzleMove({ uci: action }));
  };

  const status = createMemo<SolveStatus>(() =>
    projectSolveStatus({
      roomStatus: room.roomStatus(),
      roomPuzzleId: room.roomPuzzleId(),
      puzzleId: args.puzzleId(),
    })
  );

  const totalTokens = createMemo(() => lineLength(room.roomMoves()));

  const opponent = useOpponentStage({
    puzzleId: args.puzzleId,
    room,
    status,
  });

  const displayPosition = (): string | null => opponent().boardPosition;

  return {
    displayPosition,
    boardPosition: useBoardPosition({ game, room, status, displayPosition }),
    layoutKey: room.layoutKey,
    status,
    orientation: room.orientation,
    onMove,
    solveIdx: room.solveIdx,
    furthestSolveIdx: room.furthestSolveIdx,
    totalTokens,
    wrongAction: room.wrongAction,
    wrongMark: room.wrongMark,
    hintFrom: room.hintFrom,
    hintTo: room.hintTo,
    nextAction: useNextAction(room, status),
    solutionRevealed: room.solutionRevealed,
    opponentAnimating: () => opponent().opponentAnimating,
  };
}
