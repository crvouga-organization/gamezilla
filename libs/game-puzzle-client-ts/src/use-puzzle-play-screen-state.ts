import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  puzzleFeedConfigFingerprint,
  widenPuzzleFeedConfig,
} from '@libs/game-puzzle-shared-ts/feed-config';
import type { PuzzlePickState } from '@libs/game-puzzle-shared-ts/pick-state';
import { resolvePuzzlePickState } from '@libs/game-puzzle-shared-ts/pick-state';
import { PuzzlePlayAttr } from '@libs/game-puzzle-shared-ts/play-attr';
import { PuzzleResultAttr } from '@libs/game-puzzle-shared-ts/play-result';
import { useVisitedGameScreen } from '@libs/spaces-client-ts/use-game-screen';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { Accessor } from 'solid-js';
import { createMemo, createSignal } from 'solid-js';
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

export type PuzzlePlayScreenModel = {
  activePuzzleId: Accessor<string | null>;
  pickState: Accessor<PuzzlePickState>;
  attemptSeed: Accessor<number>;
  readyGeneration: Accessor<number>;
  startNonce: Accessor<number>;
  onRequestNext: () => void;
  start: () => void;
  leavePlay: () => void;
  includeAllPuzzles: () => void;
  testLoadingStatus: Accessor<PuzzleTestLoadingStatusProps>;
  startDenial: Accessor<Decision | null>;
};

function createTestLoadingStatus(args: {
  myId: Accessor<string>;
  placement: PuzzlePlacement;
  activePuzzleId: Accessor<string | null>;
  pickState: Accessor<PuzzlePickState>;
  poolReady: Accessor<boolean>;
}): Accessor<PuzzleTestLoadingStatusProps> {
  const { myId, placement, pickState, poolReady } = args;
  const { rated: alreadyRated } = useIsPuzzleAlreadyRated(
    () => args.activePuzzleId() ?? ''
  );
  const next = placement.next;
  return createMemo<PuzzleTestLoadingStatusProps>(() => ({
    myId: myId(),
    nextId: next.puzzleId(),
    activePuzzleId: args.activePuzzleId(),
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

function usePuzzleSetupReturn() {
  const [config] = usePuzzleFeedConfig();
  const live = useSpaceRoomSelector((state) =>
    isUnfinishedPuzzleStatus(PuzzlePlayAttr.status.from(state))
      ? (PuzzleResultAttr.attempt.from(state) ??
        PuzzlePlayAttr.puzzleId.from(state))
      : null
  );
  const [paused, setPaused] = createSignal<{
    attempt: string;
    feed: string;
  } | null>(null);
  const pausedHere = () => paused()?.attempt === live();
  const canResume = () =>
    pausedHere() && paused()?.feed === puzzleFeedConfigFingerprint(config());
  const pause = (): boolean => {
    const attempt = live();
    if (attempt === null) return false;
    setPaused({ attempt, feed: puzzleFeedConfigFingerprint(config()) });
    return true;
  };
  const reset = (): void => {
    setPaused(null);
  };
  return { pause, pausedHere, canResume, reset };
}

export function usePuzzlePlayScreenState(): PuzzlePlayScreenModel {
  const myId = useMyId();
  const gameScreen = useVisitedGameScreen();
  const { status: syncStatus } = useSyncEngine();
  const { poolReady } = usePuzzleFeedState();
  const [, setFeedConfig] = usePuzzleFeedConfig();
  const roomPuzzleId = useSpaceRoomSelector(PuzzlePlayAttr.puzzleId.from);
  const { canPick, gate, placement, clearRoomPuzzle } = useDriverPlacement(
    myId,
    poolReady
  );
  useLinkedPuzzles({ canPick, placement, denial: gate.denial });
  const next = placement.next;
  const setup = usePuzzleSetupReturn();
  const pickState = createMemo<PuzzlePickState>(() => {
    if (!canPick()) return 'waiting';
    if (setup.canResume()) return 'ready';
    return resolvePuzzlePickState({
      nextPuzzleId: next.puzzleId(),
      loading: next.loading(),
      localPuzzleTotal: next.localPuzzleTotal(),
      online: syncStatus().online,
      limitReached: gate.denial() !== null,
    });
  });

  const start = (): void => {
    if (setup.canResume()) return setup.reset();
    if (roomPuzzleId() !== null) clearRoomPuzzle();
    setup.reset();
    placement.onRequestNext();
  };

  const leavePlay = (): void => {
    if (!canPick()) return gameScreen.backFromBoard(true);
    if (setup.pause()) return;
    clearRoomPuzzle();
    placement.stop();
  };

  const activePuzzleId = () =>
    setup.pausedHere() ? null : placement.activePuzzleId();

  return {
    activePuzzleId,
    pickState,
    attemptSeed: placement.attemptSeed,
    readyGeneration: placement.readyGeneration,
    startNonce: placement.startNonce,
    onRequestNext: placement.onRequestNext,
    start,
    leavePlay,
    includeAllPuzzles: () => setFeedConfig(widenPuzzleFeedConfig),
    testLoadingStatus: createTestLoadingStatus({
      myId,
      placement,
      activePuzzleId,
      pickState,
      poolReady,
    }),
    startDenial: gate.denial,
  };
}
