import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  puzzleFeedSelectionKey,
  widenPuzzleFeedConfig,
} from '@libs/game-puzzle-shared-ts/feed-config';
import type { PuzzlePickState } from '@libs/game-puzzle-shared-ts/pick-state';
import { resolvePuzzlePickState } from '@libs/game-puzzle-shared-ts/pick-state';
import { PuzzlePlayAttr } from '@libs/game-puzzle-shared-ts/play-attr';
import { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { useVisitedGameScreen } from '@libs/spaces-client-ts/use-game-screen';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { Accessor } from 'solid-js';
import { createMemo } from 'solid-js';
import { usePuzzleFeedState } from './puzzle-feed-context';
import type { PuzzleTestLoadingStatusProps } from './puzzle-test-loading-status';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';
import {
  type PuzzlePlacement,
  useDriverPlacement,
  useLinkedPuzzles,
} from './use-puzzle-placement';
import { isUnfinishedPuzzleStatus } from './use-puzzle-player-handlers';
import { useIsPuzzleAlreadyRated } from './use-puzzle-rating-events';
import type { RatedStartGate } from './use-rated-start-gate';

export type PuzzlePlayScreenModel = {
  activePuzzleId: Accessor<string | null>;
  pickState: Accessor<PuzzlePickState>;
  attemptSeed: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
  onRequestNext: () => void;
  start: () => void;
  startDaily: (id: string) => void;
  pendingPuzzle: Accessor<string | null>;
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
  const { next } = args.placement;
  return createMemo<PuzzlePickState>(() => {
    if (!args.canPick()) return 'waiting';
    if (args.placement.isWaiting(args.feed())) return 'ready';
    if (args.placement.isArriving()) return 'loading';
    return resolvePuzzlePickState({
      nextPuzzleId: next.puzzleId(),
      loading: next.loading(),
      localPuzzleTotal: next.localPuzzleTotal(),
      online: args.online(),
      limitReached: args.gate.denial() !== null,
    });
  });
}

function useFeedNavigation(
  driver: ReturnType<typeof useDriverPlacement>,
  feed: Accessor<string>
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
      return isUnfinishedPuzzleStatus(roomStatus())
        ? { phase: 'playing', id, action: 'exit' }
        : { phase: 'finished', id };
    },
    {
      close: () => {
        if (isUnfinishedPuzzleStatus(roomStatus())) placement.setAside(feed());
        else {
          clearRoomPuzzle();
          placement.stop();
        }
      },
      menu: gameScreen.showChoices,
    }
  );
}

export function usePuzzlePlayScreenState(): PuzzlePlayScreenModel {
  const myId = useMyId();
  const { status: syncStatus } = useSyncEngine();
  const { poolReady } = usePuzzleFeedState();
  const [feedConfig, setFeedConfig] = usePuzzleFeedConfig();
  const feed = () => puzzleFeedSelectionKey(feedConfig());
  const roomPuzzleId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const status = useSpaceRoomSelector(PuzzlePlayAttr.status.from);
  const pendingPuzzle = () =>
    isUnfinishedPuzzleStatus(status()) ? roomPuzzleId() : null;
  const driver = useDriverPlacement(myId, poolReady);
  const { canPick, gate, placement, clearRoomPuzzle } = driver;
  useLinkedPuzzles({ canPick, placement, denial: gate.denial });

  const pickState = createPickState({
    canPick,
    feed,
    placement,
    gate,
    online: () => syncStatus().online,
  });

  const start = (): void => {
    if (placement.isWaiting(feed())) {
      placement.pickUp();
      return;
    }
    if (roomPuzzleId() !== null) clearRoomPuzzle();
    placement.onRequestNext();
  };

  const navigation = useFeedNavigation(driver, feed);
  const alreadyRated = useIsPuzzleAlreadyRated(
    () => placement.activePuzzleId() ?? ''
  ).rated;

  return {
    activePuzzleId: placement.activePuzzleId,
    pickState,
    attemptSeed: placement.attemptSeed,
    readyGeneration: placement.readyGeneration,
    startNonce: placement.startNonce,
    onRequestNext: placement.onRequestNext,
    start,
    pendingPuzzle,
    startDaily: (id) => {
      if (!canPick()) return;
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
