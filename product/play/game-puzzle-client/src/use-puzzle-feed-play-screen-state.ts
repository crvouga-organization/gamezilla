import type { Decision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import type { PuzzlePickState } from '@product/game-puzzle-shared/pick-state';
import { PuzzlePlayAttr } from '@product/game-puzzle-shared/play-attr';
import { puzzleFeedSelectionKey } from '@product/game-puzzle-shared/puzzle-feed-config';
import { widenPuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-selection';
import { usePlayNavigation } from '@product/spaces-client/game-stage-back';
import { useVisitedGameScreen } from '@product/spaces-client/use-game-screen';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import type { Accessor } from 'solid-js';
import { createMemo } from 'solid-js';
import { useDailyArchive } from './daily-archive-visit';
import { usePuzzleFeedState } from './puzzle-feed-context';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { PUZZLE_SCREEN, type PuzzlePlayMode } from './puzzle-screens';
import type { PuzzleTestLoadingStatusProps } from './puzzle-test-loading-status';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';
import { isUnfinishedPuzzleStatus } from './use-puzzle-feed-player-handlers';
import { usePuzzleOffer } from './use-puzzle-offer';
import {
  type PuzzlePlacement,
  useDriverPlacement,
  useLinkedPuzzles,
} from './use-puzzle-placement';
import { useIsPuzzleAlreadyRated } from './use-puzzle-rating-events';
import type { RatedStartGate } from './use-rated-start-gate';

export type PuzzleFeedPlayScreenModel = {
  activePuzzleId: Accessor<string | null>;
  pickState: Accessor<PuzzlePickState>;
  attemptSeed: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
  onRequestNext: () => void;
  start: () => void;
  startDaily: (id: string) => void;
  pendingPuzzle: Accessor<string | null>;
  pendingElsewhere: Accessor<boolean>;
  fromArchive: Accessor<boolean>;
  navigation: ReturnType<typeof usePlayNavigation>;
  includeAllPuzzles: () => void;
  testLoadingStatus: Accessor<PuzzleTestLoadingStatusProps>;
  startDenial: Accessor<Decision | null>;
  dismissStartDenial: () => void;
};

function createTestLoadingStatus(args: {
  myId: Accessor<string>;
  placement: PuzzlePlacement;
  pickState: Accessor<PuzzlePickState>;
  poolReady: Accessor<boolean>;
  alreadyRated: Accessor<boolean>;
}): Accessor<PuzzleTestLoadingStatusProps> {
  const { myId, placement, pickState, poolReady, alreadyRated } = args;
  const next = placement.next;
  return createMemo<PuzzleTestLoadingStatusProps>(() => ({
    myId: myId(),
    nextId: next.puzzleId(),
    activePuzzleId: placement.activePuzzleId(),
    pickState: pickState(),
    bandedCount: next.bandedCount(),
    fallbackCount: next.fallbackCount(),
    poolReady: poolReady(),
    loading: next.loading(),
    halfWindow: next.halfWindow(),
    source: next.source(),
    rated: !alreadyRated(),
  }));
}

function createPickState(args: {
  canPick: Accessor<boolean>;
  feed: Accessor<string>;
  placement: PuzzlePlacement;
  gate: RatedStartGate;
  online: Accessor<boolean>;
}): Accessor<PuzzlePickState> {
  const { placement } = args;
  const offer = usePuzzleOffer({
    request: () => `${placement.attemptSeed()} ${args.feed()}`,
    next: placement.next,
    online: args.online,
    limitReached: () => args.gate.denial() !== null,
  });
  return createMemo<PuzzlePickState>(() => {
    if (!args.canPick()) return 'waiting';
    if (placement.isWaiting(args.feed())) return 'ready';
    if (placement.isArriving()) return 'loading';
    return offer();
  });
}

function useFeedNavigation(
  driver: ReturnType<typeof useDriverPlacement>,
  feed: Accessor<string>,
  returnToArchive: () => boolean
) {
  const { placement, canPick, clearRoomPuzzle } = driver;
  const gameScreen = useVisitedGameScreen();
  const roomStatus = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  return usePlayNavigation(
    () => {
      const id = placement.activePuzzleId();
      if (id === null) return { phase: 'setup' };
      if (!canPick())
        return {
          phase: 'watching',
          leave: () => gameScreen.backFromBoard(true),
        };
      return { phase: 'finished', id };
    },
    {
      close: () => {
        if (returnToArchive()) return;
        if (isUnfinishedPuzzleStatus(roomStatus())) placement.setAside(feed());
        else {
          clearRoomPuzzle();
          placement.stop();
        }
      },
      menu: () => {
        if (!returnToArchive()) gameScreen.showChoices();
      },
    }
  );
}

function useRoomAttempt(mode: PuzzlePlayMode) {
  const roomPuzzleId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const status = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const pendingPuzzle = () =>
    isUnfinishedPuzzleStatus(status()) ? roomPuzzleId() : null;
  const dailyAttempt = useSpaceRoomSelector(PuzzlePlayAttr.daily.from);
  const inMode = () => dailyAttempt() === (mode === PUZZLE_SCREEN.daily);
  const pendingElsewhere = () => pendingPuzzle() !== null && !inMode();
  return { roomPuzzleId, pendingPuzzle, inMode, pendingElsewhere };
}

export function usePuzzleFeedPlayScreenState(
  mode: PuzzlePlayMode
): PuzzleFeedPlayScreenModel {
  const myId = useMyId();
  const { status: syncStatus } = useSyncEngine();
  const { poolReady } = usePuzzleFeedState();
  const [feedConfig, setFeedConfig] = usePuzzleFeedConfig();
  const feed = () => puzzleFeedSelectionKey(feedConfig());
  const { roomPuzzleId, pendingPuzzle, inMode, pendingElsewhere } =
    useRoomAttempt(mode);
  const driver = useDriverPlacement(myId, poolReady, inMode);
  const { canPick, gate, placement, clearRoomPuzzle } = driver;
  useLinkedPuzzles({ canPick, placement });

  const pickState = createPickState({
    canPick,
    feed,
    placement,
    gate,
    online: () => syncStatus().online,
  });

  const start = (): void => {
    if (pendingElsewhere()) return;
    if (placement.isWaiting(feed())) return placement.pickUp();
    if (roomPuzzleId() !== null) clearRoomPuzzle();
    placement.onRequestNext();
  };

  const archive = useDailyArchive();
  const { gameId } = usePuzzleGame();
  const fromArchive = () =>
    mode === PUZZLE_SCREEN.daily && archive?.selected()?.gameId === gameId;
  const returnToArchive = () => fromArchive() && archive?.back(gameId) === true;
  const navigation = useFeedNavigation(driver, feed, returnToArchive);
  const alreadyRated = useIsPuzzleAlreadyRated(
    () => placement.activePuzzleId() ?? ''
  ).rated;

  return {
    activePuzzleId: placement.activePuzzleId,
    pickState,
    attemptSeed: placement.attemptSeed,
    readyGeneration: placement.readyGeneration,
    startNonce: placement.startNonce,
    onRequestNext: () => {
      if (mode !== PUZZLE_SCREEN.daily) placement.onRequestNext();
      else if (!returnToArchive()) placement.stop();
    },
    start,
    pendingPuzzle,
    pendingElsewhere,
    fromArchive,
    startDaily: (id) => {
      if (!canPick() || pendingElsewhere()) return;
      if (pendingPuzzle() === id) placement.pickUp();
      else if (pendingPuzzle() === null) placement.requestLinked(id, true);
    },
    navigation,
    includeAllPuzzles: () => setFeedConfig(widenPuzzleFeedConfig),
    testLoadingStatus: createTestLoadingStatus({
      myId,
      placement,
      pickState,
      poolReady,
      alreadyRated,
    }),
    startDenial: gate.denial,
    dismissStartDenial: gate.dismiss,
  };
}
