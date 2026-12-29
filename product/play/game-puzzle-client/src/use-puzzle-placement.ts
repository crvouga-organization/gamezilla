import type { Decision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { decidePuzzlePlacement } from '@product/game-puzzle-shared/pick-state';
import {
  PUZZLE_PLAY_STATUS,
  PuzzlePlayAttr,
  type PuzzlePlayStatus,
} from '@product/game-puzzle-shared/play-attr';
import { ClearPuzzlePlay } from '@product/game-puzzle-shared/play-messages';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import { useUnlock } from '@product/permissions-client/unlock';
import { useGameScreen } from '@product/spaces-client/use-game-screen';
import { useModeVisit } from '@product/spaces-client/use-mode-visit';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  type Setter,
  untrack,
} from 'solid-js';
import { useLinkedPuzzle } from './use-linked-puzzle';
import { useNextPuzzleId } from './use-next-puzzle-id';
import { isFinishedPuzzleStatus } from './use-puzzle-feed-player-handlers';
import { usePuzzleRatingEvents } from './use-puzzle-rating-events';
import {
  type SetAsideControls,
  type SetAsidePuzzle,
  setAsideControls,
  useSetAside,
} from './use-puzzle-set-aside';
import { useIsPuzzleDriver } from './use-puzzle-space-role';
import type { RatedStartGate } from './use-rated-start-gate';
import { useRatedStartGate } from './use-rated-start-gate';

export type PuzzlePlacement = SetAsideControls & {
  activePuzzleId: Accessor<string | null>;
  attemptSeed: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
  onRequestNext: () => void;
  stop: () => void;
  requestLinked: (puzzleId: string, over: boolean) => void;
  linkedDenied: Accessor<boolean>;
  next: ReturnType<typeof useNextPuzzleId>;
};

type PlacementCommit = {
  readonly seed: number;
  readonly decision: ReturnType<typeof decidePuzzlePlacement>;
  readonly gatedSeedRef: { current: number | null };
  readonly placedAttemptRef: { current: number };
  readonly alreadyRated: (puzzleId: string) => boolean;
  readonly gate: RatedStartGate;
  readonly attemptSeed: Accessor<number>;
  readonly linked: Accessor<string | null>;
  readonly setLinked: (puzzleId: string | null) => void;
  readonly setLinkedDenied: (denied: boolean) => void;
  readonly setActivePuzzleId: (puzzleId: string | null) => void;
  readonly commitAttempt: (seed: number, armStart: boolean) => void;
  readonly clearRoomPuzzle: () => void;
};

function applyPlacement(args: PlacementCommit): void {
  const { decision, seed } = args;
  if (decision.kind === 'place' && decision.armStart) {
    if (args.gatedSeedRef.current === seed) return;
    args.gatedSeedRef.current = seed;
    const kind = untrack(() => args.alreadyRated(decision.puzzleId))
      ? 'repeat'
      : 'rated';
    const start = args.gate.start(decision.puzzleId, kind);
    void start.then((allowed) => {
      if (args.attemptSeed() !== seed) return;
      const wasLinked = decision.puzzleId === untrack(args.linked);
      if (wasLinked) args.setLinked(null);
      args.setLinkedDenied(wasLinked && !allowed);
      if (allowed) {
        args.setActivePuzzleId(decision.puzzleId);
        args.commitAttempt(seed, true);
        return;
      }
      args.placedAttemptRef.current = seed;
      args.setActivePuzzleId(null);
      args.clearRoomPuzzle();
    });
    return;
  }
  if (decision.kind === 'place') {
    args.setActivePuzzleId(decision.puzzleId);
    args.commitAttempt(seed, false);
    return;
  }
  if (decision.kind === 'drop') {
    args.setActivePuzzleId(null);
    args.placedAttemptRef.current = seed;
  }
}

type PuzzlePlacementInput = {
  myId: Accessor<string>;
  roomPuzzleId: Accessor<string | null>;
  roomReady: Accessor<boolean>;
  poolReady: Accessor<boolean>;
  canPick: Accessor<boolean>;
  gate: RatedStartGate;
  clearRoomPuzzle: () => void;
};

type PlacementFacts = Omit<
  Parameters<typeof decidePuzzlePlacement>[0],
  'placedSeed'
>;
type PlacementBoard = Omit<PlacementCommit, 'seed' | 'decision'>;

function placeFrom(facts: PlacementFacts, board: PlacementBoard): void {
  applyPlacement({
    ...board,
    seed: facts.seed,
    decision: decidePuzzlePlacement({
      ...facts,
      placedSeed: board.placedAttemptRef.current,
    }),
  });
}

function createLinkedPuzzleRequest(state: {
  activePuzzleId: Accessor<string | null>;
  roomPuzzleId: Accessor<string | null>;
  setActivePuzzleId: Setter<string | null>;
  setLinked: Setter<string | null>;
  setAttemptSeed: Setter<number>;
  clearRoomPuzzle: () => void;
}): PuzzlePlacement['requestLinked'] {
  return (puzzleId, over) => {
    const onBoard =
      untrack(state.activePuzzleId) === puzzleId ||
      untrack(state.roomPuzzleId) === puzzleId;
    if (onBoard && !over) return;
    state.clearRoomPuzzle();
    if (onBoard) state.setActivePuzzleId(null);
    state.setLinked(puzzleId);
    state.setAttemptSeed((seed) => seed + 1);
  };
}

function useAlreadyRatedPuzzle(): {
  readonly alreadyRated: (puzzleId: string) => boolean;
  readonly isLoading: Accessor<boolean>;
} {
  const { hasPuzzle, isLoading } = usePuzzleRatingEvents();
  return {
    alreadyRated: hasPuzzle,
    isLoading,
  };
}

function usePlacementCycle(
  args: PuzzlePlacementInput,
  state: {
    readonly activePuzzleId: Accessor<string | null>;
    readonly attemptSeed: Accessor<number>;
    readonly next: ReturnType<typeof useNextPuzzleId>;
    readonly linked: Accessor<string | null>;
    readonly ratingsLoading: Accessor<boolean>;
  },
  board: PlacementBoard
): void {
  createEffect(
    (): PlacementFacts | null =>
      !args.roomReady() ||
      state.ratingsLoading() ||
      (args.canPick() && args.gate.isLoading())
        ? null
        : {
            active: state.activePuzzleId(),
            seed: state.attemptSeed(),
            nextId: state.next.puzzleId(),
            room: args.roomPuzzleId(),
            nextLoading: state.next.loading(),
            canPick: args.canPick(),
            linked: state.linked(),
          },
    (facts) => {
      if (facts !== null) untrack(() => placeFrom(facts, board));
    }
  );
}

type PlacementBoardState = {
  readonly alreadyRated: (puzzleId: string) => boolean;
  readonly attemptSeed: Accessor<number>;
  readonly linked: Accessor<string | null>;
  readonly setLinked: Setter<string | null>;
  readonly setLinkedDenied: Setter<boolean>;
  readonly setActivePuzzleId: Setter<string | null>;
  readonly setReadyGeneration: Setter<number>;
  readonly setStartNonce: Setter<number>;
};

function createPlacementBoard(
  args: PuzzlePlacementInput,
  state: PlacementBoardState
): PlacementBoard {
  const placedAttemptRef: { current: number } = { current: 0 };
  const gatedSeedRef: { current: number | null } = { current: null };
  const commitAttempt = (seed: number, armStart: boolean): void => {
    placedAttemptRef.current = seed;
    state.setReadyGeneration(seed);
    if (armStart) state.setStartNonce((n) => n + 1);
  };
  return {
    gatedSeedRef,
    placedAttemptRef,
    alreadyRated: state.alreadyRated,
    gate: args.gate,
    attemptSeed: state.attemptSeed,
    linked: state.linked,
    setLinked: state.setLinked,
    setLinkedDenied: state.setLinkedDenied,
    setActivePuzzleId: state.setActivePuzzleId,
    commitAttempt,
    clearRoomPuzzle: args.clearRoomPuzzle,
  };
}

function createPlacementControls(
  args: PuzzlePlacementInput,
  state: {
    readonly aside: SetAsidePuzzle;
    readonly board: PlacementBoard;
    readonly activePuzzleId: Accessor<string | null>;
    readonly attemptSeed: Accessor<number>;
    readonly setActivePuzzleId: Setter<string | null>;
    readonly setLinked: Setter<string | null>;
    readonly setAttemptSeed: Setter<number>;
  }
): SetAsideControls &
  Pick<PuzzlePlacement, 'onRequestNext' | 'stop' | 'requestLinked'> {
  const { aside, activePuzzleId, setActivePuzzleId, setAttemptSeed } = state;
  const takeOffBoard = (): void => {
    const seed = untrack(state.attemptSeed) + 1;
    state.board.placedAttemptRef.current = seed;
    setAttemptSeed(seed);
    setActivePuzzleId(null);
  };
  const requestLinked = createLinkedPuzzleRequest({
    activePuzzleId,
    roomPuzzleId: args.roomPuzzleId,
    setActivePuzzleId,
    setLinked: state.setLinked,
    setAttemptSeed,
    clearRoomPuzzle: args.clearRoomPuzzle,
  });
  return {
    onRequestNext: () => {
      aside.set(null);
      setAttemptSeed((s) => s + 1);
    },
    stop: () => {
      aside.set(null);
      takeOffBoard();
    },
    ...setAsideControls(aside, {
      activePuzzleId,
      roomPuzzleId: args.roomPuzzleId,
      takeOffBoard,
    }),
    requestLinked: (puzzleId, over) => {
      aside.set(null);
      requestLinked(puzzleId, over);
    },
  };
}

export function usePuzzlePlacement(
  args: PuzzlePlacementInput
): PuzzlePlacement {
  const [activePuzzleId, setActivePuzzleId] = createSignal<string | null>(null);
  const [linked, setLinked] = createSignal<string | null>(null);
  const { alreadyRated, isLoading: ratingsLoading } = useAlreadyRatedPuzzle();
  const [linkedDenied, setLinkedDenied] = createSignal(false);
  const [attemptSeed, setAttemptSeed] = createSignal(0);
  const [readyGeneration, setReadyGeneration] = createSignal(0);
  const [startNonce, setStartNonce] = createSignal(0);
  const aside = useSetAside(args.roomPuzzleId);
  const next = useNextPuzzleId({
    currentPuzzleId: () => activePuzzleId() ?? aside.offeredRoomPuzzleId(),
    seed: () => `${args.myId()}-${attemptSeed()}`,
    poolReady: args.poolReady,
  });

  const board = createPlacementBoard(args, {
    alreadyRated,
    attemptSeed,
    linked,
    setLinked,
    setLinkedDenied,
    setActivePuzzleId,
    setReadyGeneration,
    setStartNonce,
  });
  usePlacementCycle(
    { ...args, roomPuzzleId: aside.offeredRoomPuzzleId },
    { activePuzzleId, attemptSeed, next, linked, ratingsLoading },
    board
  );

  return {
    activePuzzleId,
    attemptSeed,
    readyGeneration,
    startNonce,
    ...createPlacementControls(args, {
      aside,
      board,
      activePuzzleId,
      attemptSeed,
      setActivePuzzleId,
      setLinked,
      setAttemptSeed,
    }),
    linkedDenied,
    next,
  };
}

function useUnlockDeniedLink(args: {
  linkedDenied: Accessor<boolean>;
  denial: Accessor<Decision | null>;
}): void {
  const unlock = useUnlock();
  createEffect(
    () => (args.linkedDenied() ? args.denial() : null),
    (denial) => {
      if (denial !== null) untrack(() => unlock.run(denial));
    }
  );
}

function useLinkedPuzzleRequest(args: {
  canPick: Accessor<boolean>;
  activePuzzleId: Accessor<string | null>;
  roomStatus: Accessor<PuzzlePlayStatus>;
  requestLinked: (puzzleId: string, over: boolean) => void;
}): void {
  const link = useLinkedPuzzle();
  const gameScreen = useGameScreen();
  const pathname = usePathname();
  const router = useRouter();
  const requested: { current: string | null } = { current: null };
  createEffect(
    () => {
      const target = link();
      if (!target || target.screen !== gameScreen.screen() || !args.canPick())
        return null;
      const linked = target.id;
      return {
        linked,
        placed:
          args.activePuzzleId() === linked &&
          args.roomStatus() !== PUZZLE_PLAY_STATUS.idle,
      };
    },
    (request) => {
      if (request === null) return;
      if (requested.current !== request.linked) {
        requested.current = request.linked;
        const over = untrack(() => isFinishedPuzzleStatus(args.roomStatus()));
        untrack(() => args.requestLinked(request.linked, over));
        if (over) return;
      }
      if (request.placed) untrack(() => router.replace(pathname()));
    }
  );
}

export function useLinkedPuzzles(args: {
  canPick: Accessor<boolean>;
  placement: PuzzlePlacement;
  denial: Accessor<Decision | null>;
}): void {
  const roomStatus = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  useUnlockDeniedLink({
    linkedDenied: args.placement.linkedDenied,
    denial: args.denial,
  });
  useLinkedPuzzleRequest({
    canPick: args.canPick,
    activePuzzleId: args.placement.activePuzzleId,
    roomStatus,
    requestLinked: args.placement.requestLinked,
  });
}

function useShownRoomPuzzle(
  inMode: Accessor<boolean>
): Accessor<string | null> {
  const puzzleId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const status = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const attempt = useSpaceRoomSelector(PuzzleResultAttr.attempt.from);
  const visit = useModeVisit();
  return createMemo(() => {
    const id = puzzleId();
    if (id === null || status() === PUZZLE_PLAY_STATUS.idle) return null;
    if (!inMode()) return null;
    const over = isFinishedPuzzleStatus(status());
    return visit.showsPuzzle(attempt() ?? id, over) ? id : null;
  });
}

export function useDriverPlacement(
  myId: Accessor<string>,
  poolReady: Accessor<boolean>,
  inMode: Accessor<boolean>
): {
  canPick: Accessor<boolean>;
  gate: RatedStartGate;
  placement: PuzzlePlacement;
  clearRoomPuzzle: () => void;
} {
  const dispatch = useSpaceRoomDispatch();
  const canPick = useIsPuzzleDriver();
  const roomStatus = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const roomSynced = useSpaceRoomStatusField('isSynced');
  const { status: syncStatus } = useSyncEngine();
  const gate = useRatedStartGate();
  const clearRoomPuzzle = (): void => {
    dispatch(ClearPuzzlePlay({}));
  };
  const placement = usePuzzlePlacement({
    myId,
    roomPuzzleId: useShownRoomPuzzle(inMode),
    roomReady: () =>
      roomSynced() ||
      roomStatus() !== PUZZLE_PLAY_STATUS.idle ||
      !reachesServer(syncStatus()),
    poolReady,
    canPick,
    gate,
    clearRoomPuzzle,
  });
  return { canPick, gate, placement, clearRoomPuzzle };
}
