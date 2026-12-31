import { createSteadyEffect } from '@platform/clock-client/steady';
import { useMyId } from '@product/auth-client/use-current-user';
import { registerFeedbackContext } from '@product/feedback-shared/context';
import { PuzzlePlayAttr } from '@product/game-puzzle-shared/play-attr';
import {
  ClearPuzzleRecommendation,
  ReclaimPuzzlePlay,
  RecommendPuzzleMove,
  StartPuzzlePlay,
} from '@product/game-puzzle-shared/play-messages';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import {
  decidePuzzleSessionStart,
  shouldReclaimPuzzleDrive,
} from '@product/game-puzzle-shared/session-start-policy';
import { lineActions } from '@product/game-puzzle-shared/step';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import type { PuzzleAttempt, PuzzleCompanionLine } from './puzzle-feed-client';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleEntityAndInteractions } from './puzzle-feed-play-queries';
import { usePuzzleAutoAdvance } from './use-puzzle-auto-advance';
import { usePuzzleClock } from './use-puzzle-clock';
import { usePuzzleCompletion } from './use-puzzle-completion';
import { usePuzzleFeedPlayerControls } from './use-puzzle-feed-player-controls';
import { usePuzzleCompanion } from './use-puzzle-feed-player-presentation';
import { usePuzzleFeedPlayerVisual } from './use-puzzle-feed-player-visual';
import { usePuzzleInteractionRecorder } from './use-puzzle-interaction-recorder';
import { usePuzzleRecommendations } from './use-puzzle-recommendations';
import { usePuzzleSolver } from './use-puzzle-solver';
import {
  useCanLeadSpacePuzzle,
  useIsPuzzleDriver,
} from './use-puzzle-space-role';

function useReclaimPuzzleDrive(canDrive: Accessor<boolean>): void {
  const memberId = useMyId();
  const dispatch = useSpaceRoomDispatch();
  const roomStatus = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const driverIdentity = useSpaceRoomSelector(
    PuzzlePlayAttr.driverIdentity.from
  );
  const roomSynced = useSpaceRoomStatusField('isSynced');
  createSteadyEffect(
    () =>
      shouldReclaimPuzzleDrive({
        canDrive: canDrive(),
        memberId: memberId(),
        roomStatus: roomStatus(),
        driverIdentity: driverIdentity(),
        roomSynced: roomSynced(),
      }),
    (reclaim) => {
      if (reclaim) untrack(() => dispatch(ReclaimPuzzlePlay({})));
    }
  );
}

function useStartPuzzleSessionOnMount(args: {
  canDrive: Accessor<boolean>;
  puzzleId: Accessor<string>;
  fen: Accessor<string>;
  movesStr: Accessor<string>;
  playGeneration: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
}): void {
  const dispatch = useSpaceRoomDispatch();
  const roomStatus = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const roomPuzzleId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const myId = useMyId();
  const lastStartedNonceRef: { current: number } = { current: 0 };
  createSteadyEffect(
    () => ({
      canDrive: args.canDrive(),
      identityReady: myId().length > 0,
      startNonce: args.startNonce(),
      playGeneration: args.playGeneration(),
      readyGeneration: args.readyGeneration(),
      roomStatus: roomStatus(),
      roomPuzzleId: roomPuzzleId(),
      fen: args.fen(),
      moves: args.movesStr(),
    }),
    (facts) => {
      const decision = decidePuzzleSessionStart({
        ...facts,
        lastStartedNonce: lastStartedNonceRef.current,
      });
      if (decision.kind === 'skip') return;
      lastStartedNonceRef.current = facts.startNonce;
      if (decision.kind === 'start')
        untrack(() =>
          dispatch(
            StartPuzzlePlay({
              puzzleId: args.puzzleId(),
              fen: facts.fen,
              moves: facts.moves,
            })
          )
        );
    }
  );
}

function usePuzzleRecommendDispatch(position: Accessor<string | null>): {
  recommendBump: Accessor<number>;
  onRecommendAction: (action: string) => void;
  onClearMyRecommendation: () => void;
} {
  const dispatch = useSpaceRoomDispatch();
  const { game } = usePuzzleGame();
  const [recommendBump, setRecommendBump] = createSignal(0);
  return {
    recommendBump,
    onRecommendAction: (action: string): void => {
      const at = position();
      const marks = at === null ? null : game.puzzles.marks(at, action);
      if (marks === null) return;
      const from = marks.from ?? marks.to;
      if (!game.puzzles.isCell(from) || !game.puzzles.isCell(marks.to)) return;
      dispatch(RecommendPuzzleMove({ from, to: marks.to }));
      setRecommendBump((n) => n + 1);
    },
    onClearMyRecommendation: (): void => {
      dispatch(ClearPuzzleRecommendation({}));
    },
  };
}

function usePuzzleEntity(puzzleId: Accessor<string>) {
  const canDrive = useIsPuzzleDriver();
  const entity = usePuzzleEntityAndInteractions(puzzleId);
  return {
    canDrive,
    fen: createMemo(() => entity.fen),
    movesStr: createMemo(() => entity.movesStr),
    rating: createMemo(() => entity.rating),
    ratingDeviation: createMemo(() => entity.ratingDeviation),
    themes: createMemo(() => entity.themes),
    interactions: createMemo(() => entity.interactions),
    interactionsReady: createMemo(
      () => entity.interactionsReady && !entity.isLoading
    ),
    startedAtMs: useSpaceRoomSelector(PuzzlePlayAttr.startedAtMs.from),
    endedAtMs: useSpaceRoomSelector(PuzzlePlayAttr.endedAtMs.from),
    driverIdentity: useSpaceRoomSelector(PuzzlePlayAttr.driverIdentity.from),
  };
}

type PuzzleEntity = ReturnType<typeof usePuzzleEntity>;

function usePuzzleSolving(args: {
  puzzleId: Accessor<string>;
  entity: PuzzleEntity;
  canDrive: Accessor<boolean>;
}) {
  const solver = usePuzzleSolver({ puzzleId: args.puzzleId });
  const recorder = usePuzzleInteractionRecorder({
    puzzleId: args.puzzleId,
    puzzleRating: args.entity.rating,
    puzzleRatingDeviation: args.entity.ratingDeviation,
    status: solver.status,
    solveIdx: solver.solveIdx,
    interactions: args.entity.interactions,
    interactionsReady: args.entity.interactionsReady,
    canRecord: args.canDrive,
    attemptKey: useSpaceRoomSelector(PuzzleResultAttr.attempt.from),
    attemptDecided: useSpaceRoomSelector(
      (state) => PuzzleResultAttr.outcome.from(state) !== null
    ),
  });
  return { solver, recorder };
}

function usePuzzleFeedPlayerModel(args: {
  puzzleId: Accessor<string>;
  playGeneration: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
}) {
  const entity = usePuzzleEntity(args.puzzleId);
  const { canDrive, fen, movesStr, startedAtMs, endedAtMs } = entity;
  useReclaimPuzzleDrive(canDrive);
  useStartPuzzleSessionOnMount({
    canDrive,
    puzzleId: args.puzzleId,
    fen,
    movesStr,
    playGeneration: args.playGeneration,
    readyGeneration: args.readyGeneration,
    startNonce: args.startNonce,
  });
  const { solver, recorder } = usePuzzleSolving({
    puzzleId: args.puzzleId,
    entity,
    canDrive,
  });

  return {
    puzzleId: args.puzzleId,
    rating: entity.rating,
    ratingDeviation: entity.ratingDeviation,
    themes: entity.themes,
    interactions: entity.interactions,
    movesStr,
    initialPosition: fen,
    displayPosition: solver.displayPosition,
    boardPosition: solver.boardPosition,
    layoutKey: solver.layoutKey,
    status: solver.status,
    orientation: solver.orientation,
    onMoveRaw: solver.onMove,
    solveIdx: solver.solveIdx,
    furthestSolveIdx: solver.furthestSolveIdx,
    totalTokens: solver.totalTokens,
    wrongAction: solver.wrongAction,
    wrongMark: solver.wrongMark,
    hintFrom: solver.hintFrom,
    hintTo: solver.hintTo,
    nextAction: solver.nextAction,
    solutionRevealed: solver.solutionRevealed,
    opponentAnimating: solver.opponentAnimating,
    appendUsedHint: recorder.appendUsedHint,
    setLastAction: recorder.setLastAction,
    startedAtMs,
    endedAtMs,
    driverIdentity: entity.driverIdentity,
    canDrive,
  };
}

function usePuzzleInteractionUi(args: {
  puzzleId: Accessor<string>;
  onRequestNext: () => void;
  m: ReturnType<typeof usePuzzleFeedPlayerModel>;
}) {
  const completion = usePuzzleCompletion({
    puzzleId: args.m.puzzleId,
    interactions: args.m.interactions,
    status: args.m.status,
  });
  const controls = usePuzzleFeedPlayerControls({
    puzzleId: args.m.puzzleId,
    moves: args.m.movesStr,
    solveIdx: args.m.solveIdx,
    furthestSolveIdx: args.m.furthestSolveIdx,
    position: args.m.displayPosition,
    startedAtMs: args.m.startedAtMs,
    status: args.m.status,
    hintFrom: args.m.hintFrom,
    solutionRevealed: args.m.solutionRevealed,
    onMoveRaw: args.m.onMoveRaw,
    setLastAction: args.m.setLastAction,
    appendUsedHint: args.m.appendUsedHint,
    onRequestNext: args.onRequestNext,
  });
  const visual = usePuzzleFeedPlayerVisual({
    status: args.m.status,
    wrongMark: args.m.wrongMark,
    hintFrom: args.m.hintFrom,
    hintTo: args.m.hintTo,
    hintStage: controls.hintStage,
    atFrontier: controls.atFrontier,
  });
  return { completion, controls, visual };
}

function usePuzzleSidePanels(m: ReturnType<typeof usePuzzleFeedPlayerModel>) {
  const myId = useMyId();
  const recommendations = usePuzzleRecommendations({
    excludeMemberId: () => (m.canDrive() ? null : myId()),
  });
  const clock = usePuzzleClock({
    puzzleId: m.puzzleId,
    status: m.status,
    startedAtMs: m.startedAtMs,
    endedAtMs: m.endedAtMs,
  });
  const recommend = usePuzzleRecommendDispatch(m.displayPosition);
  const recommendationProbe = createMemo(() =>
    recommendations
      .entries()
      .map((entry) => `${entry.by}:${entry.from}-${entry.to}`)
      .join(',')
  );
  return {
    recommendations,
    clock,
    recommend,
    leadsPuzzle: useCanLeadSpacePuzzle(),
    recommendationProbe,
  };
}

function usePuzzleFeedPlayerUi(args: {
  puzzleId: Accessor<string>;
  onRequestNext: () => void;
  m: ReturnType<typeof usePuzzleFeedPlayerModel>;
}) {
  const { completion, controls, visual } = usePuzzleInteractionUi(args);
  const panels = usePuzzleSidePanels(args.m);
  return frozenPlayerModel({
    m: args.m,
    controls,
    visual,
    completion,
    ...panels,
    puzzleId: args.m.puzzleId,
  });
}

function frozenPlayerModel(args: {
  m: ReturnType<typeof usePuzzleFeedPlayerModel>;
  controls: ReturnType<typeof usePuzzleFeedPlayerControls>;
  visual: ReturnType<typeof usePuzzleFeedPlayerVisual>;
  completion: ReturnType<typeof usePuzzleCompletion>;
  recommendations: ReturnType<typeof usePuzzleRecommendations>;
  clock: ReturnType<typeof usePuzzleClock>;
  recommend: ReturnType<typeof usePuzzleRecommendDispatch>;
  leadsPuzzle: Accessor<boolean>;
  recommendationProbe: Accessor<string>;
  puzzleId: Accessor<string>;
}) {
  const { m, controls, visual, completion, recommendations, clock, recommend } =
    args;
  return {
    completion,
    puzzleId: m.puzzleId,
    rating: m.rating,
    themes: m.themes,
    statusKind: visual.statusKind,
    displayPosition: m.displayPosition,
    boardPosition: m.boardPosition,
    layoutKey: m.layoutKey,
    orientation: m.orientation,
    status: m.status,
    atFrontier: controls.atFrontier,
    opponentAnimating: m.opponentAnimating,
    hintStage: controls.hintStage,
    idea: controls.idea,
    canGoForward: controls.canGoForward,
    onMove: controls.onMove,
    marks: visual.marks,
    onHint: controls.onHint,
    hintDenial: controls.hintDenial,
    dismissHintDenial: controls.dismissHintDenial,
    onSolution: controls.onSolution,
    onRetry: controls.onRetry,
    onSkip: controls.onSkip,
    onNext: controls.onNext,
    hintFrom: m.hintFrom,
    hintTo: m.hintTo,
    nextAction: m.nextAction,
    wrongAction: m.wrongAction,
    solveIdx: m.solveIdx,
    movesStr: m.movesStr,
    driverIdentity: m.driverIdentity,
    isSpectator: createMemo(() => m.status() !== 'loading' && !m.canDrive()),
    clockElapsedMs: clock.elapsedMs,
    clockRunning: clock.running,
    recommendationEntries: recommendations.entries,
    suggestions: recommendations.suggestions,
    onRecommendAction: recommend.onRecommendAction,
    onClearMyRecommendation: recommend.onClearMyRecommendation,
    recommendBump: recommend.recommendBump,
    leadsPuzzle: args.leadsPuzzle,
    recommendationProbe: args.recommendationProbe,
  };
}

type PuzzlePlayerUiModel = ReturnType<typeof frozenPlayerModel>;

export type PuzzleFeedPlayerChromeModel = PuzzlePlayerUiModel & {
  readonly attempt: PuzzleAttempt;
  readonly companion: Accessor<PuzzleCompanionLine | null>;
};

function usePuzzleAttempt(p: PuzzlePlayerUiModel): PuzzleAttempt {
  return {
    puzzleId: p.puzzleId,
    status: p.status,
    line: p.movesStr,
    solveIdx: p.solveIdx,
    layoutKey: p.layoutKey,
    position: p.displayPosition,
    solverSide: p.orientation,
    hintStage: p.hintStage,
    hintFrom: p.hintFrom,
    hintTo: p.hintTo,
    nextAction: p.nextAction,
    remaining: () => lineActions(p.movesStr()).slice(p.solveIdx()),
    wrongAction: p.wrongAction,
    interactive: createMemo(
      () =>
        !p.isSpectator() &&
        p.status() === 'solving' &&
        p.atFrontier() &&
        !p.opponentAnimating()
    ),
    opponentReplying: p.opponentAnimating,
    viewingHistory: () => !p.atFrontier(),
    spectating: p.isSpectator,
    leadsPuzzle: p.leadsPuzzle,
    statusKind: p.statusKind,
    clockElapsedMs: p.clockElapsedMs,
    rating: p.rating,
    themes: p.themes,
    helped: useSpaceRoomSelector(PuzzleResultAttr.usedHint.from),
    suggestionsProbe: p.recommendationProbe,
    completion: p.completion,
  };
}

export function usePuzzleFeedPlayerState(args: {
  puzzleId: Accessor<string>;
  playGeneration: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
  onRequestNext: () => void;
  autoAdvance: boolean;
}): PuzzleFeedPlayerChromeModel {
  const m = usePuzzleFeedPlayerModel({
    puzzleId: args.puzzleId,
    playGeneration: args.playGeneration,
    readyGeneration: args.readyGeneration,
    startNonce: args.startNonce,
  });
  const ui = usePuzzleFeedPlayerUi({
    puzzleId: args.puzzleId,
    onRequestNext: args.onRequestNext,
    m,
  });
  if (args.autoAdvance)
    usePuzzleAutoAdvance({
      status: m.status,
      canDrive: m.canDrive,
      onNext: ui.onNext,
    });
  onCleanup(
    registerFeedbackContext({
      name: 'chess-puzzle',
      collect: () => ({
        puzzleId: m.puzzleId(),
        solutionMoves: m.movesStr(),
        initialPosition: m.initialPosition(),
        displayPosition: m.displayPosition(),
        orientation: m.orientation(),
        status: m.status(),
        solveIndex: m.solveIdx(),
        furthestSolveIndex: m.furthestSolveIdx(),
        hintStage: ui.hintStage(),
        playGeneration: args.playGeneration(),
        readyGeneration: args.readyGeneration(),
      }),
    })
  );
  const attempt = usePuzzleAttempt(ui);
  return { ...ui, attempt, companion: usePuzzleCompanion(attempt, ui.idea) };
}
