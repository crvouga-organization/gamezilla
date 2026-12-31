import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import { useMyId } from '@product/auth-client/use-current-user';
import { hasPendingPlay } from '@product/game-puzzle-shared/derive';
import type { PuzzleInteractionRow } from '@product/game-puzzle-shared/interaction-entities';
import { PUZZLE_INTERACTION_KIND } from '@product/game-puzzle-shared/interaction-entities';
import { syncInteractionForRoomStatus } from '@product/game-puzzle-shared/interaction-status-sync';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import { PUZZLE_PLAY_STATUS } from '@product/game-puzzle-shared/play-attr';
import { type Accessor, untrack } from 'solid-js';
import { usePuzzleInteractionWrites } from './use-puzzle-interaction-writes';

export type InteractionRecorderArgs = {
  puzzleId: Accessor<string>;
  puzzleRating: Accessor<number>;
  puzzleRatingDeviation: Accessor<number>;
  status: Accessor<PuzzlePlayStatus | 'loading'>;
  solveIdx: Accessor<number>;
  interactions: Accessor<readonly PuzzleInteractionRow[]>;
  interactionsReady: Accessor<boolean>;
  canRecord: Accessor<boolean>;
  attemptKey: Accessor<string | null>;
  attemptDecided: Accessor<boolean>;
};

type Ref<T> = { current: T };

function useRecordStarted(args: {
  recorder: InteractionRecorderArgs;
  myId: Accessor<string>;
  attemptKey: Accessor<string | null>;
  append: () => void;
}): void {
  const handledRef: Ref<string | null> = { current: null };
  const r = args.recorder;
  createSteadyEffect(
    () => {
      const key = args.attemptKey();
      if (key === null || !r.canRecord() || args.myId().length === 0)
        return null;
      if (!r.interactionsReady() || r.status() === 'loading') return null;
      const solving = r.status() === PUZZLE_PLAY_STATUS.solving;
      return { key, begins: solving && !r.attemptDecided() };
    },
    (attempt) => {
      if (attempt === null || handledRef.current === attempt.key) return;
      handledRef.current = attempt.key;
      if (!attempt.begins) return;
      untrack(() => {
        if (!hasPendingPlay(r.interactions(), r.puzzleId())) args.append();
      });
    }
  );
}

type MoveSeen = {
  readonly puzzleId: string;
  readonly status: PuzzlePlayStatus | 'loading';
  readonly canRecord: boolean;
  readonly myId: string;
  readonly solveIdx: number;
};

type MoveAppend = Parameters<
  typeof syncInteractionForRoomStatus
>[0]['appendInteraction'];

function hasMoved(now: MoveSeen, before: MoveSeen | undefined): boolean {
  return (
    before === undefined ||
    before.puzzleId !== now.puzzleId ||
    before.status !== now.status ||
    before.canRecord !== now.canRecord ||
    before.myId !== now.myId ||
    before.solveIdx !== now.solveIdx
  );
}

function createMoveTracker(append: MoveAppend) {
  const prevStatusRef: Ref<PuzzlePlayStatus | 'loading' | null> = {
    current: null,
  };
  const prevSolveIdxRef: Ref<number | null> = { current: null };
  const lastUciRef: Ref<string | null> = { current: null };
  const syncStatus = (now: MoveSeen): void => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = now.status;
    if (now.canRecord)
      syncInteractionForRoomStatus({
        prev,
        status: now.status,
        myId: now.myId,
        solveIdx: now.solveIdx,
        prevSolveIdx: prevSolveIdxRef.current,
        lastUci: lastUciRef.current,
        appendInteraction: append,
      });
    lastUciRef.current = null;
  };
  const forgetPuzzle = (): void => {
    prevStatusRef.current = null;
    prevSolveIdxRef.current = null;
    lastUciRef.current = null;
  };
  return {
    observe(now: MoveSeen, before: MoveSeen | undefined): void {
      if (before?.puzzleId !== now.puzzleId) forgetPuzzle();
      if (hasMoved(now, before)) untrack(() => syncStatus(now));
      prevSolveIdxRef.current = now.solveIdx;
    },
    setLastUci(uci: string): void {
      lastUciRef.current = uci;
    },
  };
}

function useRecordMoves(args: {
  recorder: InteractionRecorderArgs;
  myId: Accessor<string>;
  append: MoveAppend;
}): (uci: string) => void {
  const r = args.recorder;
  const tracker = createMoveTracker(args.append);
  createSteadyEffect(
    (): MoveSeen => ({
      puzzleId: r.puzzleId(),
      status: r.status(),
      canRecord: r.canRecord(),
      myId: args.myId(),
      solveIdx: r.solveIdx(),
    }),
    (now, before) => tracker.observe(now, before)
  );
  return (uci) => tracker.setLastUci(uci);
}

export function usePuzzleInteractionRecorder(args: InteractionRecorderArgs): {
  appendUsedHint: () => Promise<void>;
  setLastAction: (uci: string) => void;
} {
  const myId = useMyId();
  const log = useLogger('puzzle-feed-recorder');
  const { appendInteraction } = usePuzzleInteractionWrites({
    puzzleId: args.puzzleId,
    puzzleRating: args.puzzleRating,
    puzzleRatingDeviation: args.puzzleRatingDeviation,
    solveIdx: args.solveIdx,
    attemptKey: args.attemptKey,
  });

  const reportWriteFailure = (what: string) => (error: unknown) => {
    log.error(`puzzle interaction write failed: ${what}`, {
      puzzleId: args.puzzleId(),
      error,
    });
  };

  const attemptKey = (): string | null => {
    return args.attemptKey();
  };

  useRecordStarted({
    recorder: args,
    myId,
    attemptKey,
    append: () => {
      appendInteraction(PUZZLE_INTERACTION_KIND.started).catch(
        reportWriteFailure(PUZZLE_INTERACTION_KIND.started)
      );
    },
  });

  const setLastAction = useRecordMoves({
    recorder: args,
    myId,
    append: (kind, extra) => {
      appendInteraction(kind, extra).catch(reportWriteFailure(kind));
    },
  });

  const appendUsedHint = async (): Promise<void> => {
    if (!args.canRecord()) return;
    await appendInteraction(PUZZLE_INTERACTION_KIND.usedHint).catch(
      reportWriteFailure(PUZZLE_INTERACTION_KIND.usedHint)
    );
  };

  return { appendUsedHint, setLastAction };
}
