import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useCreateId } from '@platform/uuid-client/solid';
import { useMyId } from '@product/auth-client/use-current-user';
import type {
  PuzzleInteractionKind,
  PuzzleOutcomeKind,
} from '@product/game-puzzle-shared/interaction-entities';
import type { Accessor } from 'solid-js';
import { PuzzleInteractionDb } from './puzzle-interaction-db';
import type { AcceptedMove } from './recover-puzzle-moves';

type AppendExtra = {
  uci?: string | null;
  correct?: boolean | null;
  solveIdx?: number;
};

type PuzzleWriteArgs = {
  puzzleId: Accessor<string>;
  puzzleRating: Accessor<number>;
  puzzleRatingDeviation: Accessor<number>;
  solveIdx: Accessor<number>;
  attemptKey: Accessor<string | null>;
  followedLine?: Accessor<string>;
  missingMoves?: Accessor<readonly AcceptedMove[]>;
};

export function usePuzzleInteractionWrites(args: PuzzleWriteArgs): {
  appendInteraction: (
    kind: PuzzleInteractionKind,
    extra?: AppendExtra
  ) => Promise<void>;
  finalizePlay: (
    terminalKind: PuzzleOutcomeKind,
    scorePermille: 0 | 500 | 1000
  ) => Promise<void>;
} {
  const myId = useMyId();
  const interactionDb = new PuzzleInteractionDb(
    useMutationClient(),
    useCreateId()
  );

  const appendInteraction = async (
    kind: PuzzleInteractionKind,
    extra?: AppendExtra
  ): Promise<void> => {
    if (myId().length === 0) return;
    await interactionDb.appendRow(
      {
        ownerId: myId(),
        puzzleId: args.puzzleId(),
        puzzleRating: args.puzzleRating(),
        kind,
        solveIdx: extra?.solveIdx ?? args.solveIdx(),
        uci: extra?.uci ?? null,
        correct: extra?.correct ?? null,
      },
      args.attemptKey()
    );
  };

  const finalizePlay = async (
    terminalKind: PuzzleOutcomeKind,
    scorePermille: 0 | 500 | 1000
  ): Promise<void> => {
    if (myId().length === 0) return;
    const attemptKey = args.attemptKey();
    if (attemptKey === null) return;
    await interactionDb.finalizeRatedAttempt({
      attemptKey,
      ownerId: myId(),
      puzzleId: args.puzzleId(),
      puzzleRating: args.puzzleRating(),
      puzzleRatingDeviation: args.puzzleRatingDeviation(),
      solveIdx: args.solveIdx(),
      missingMoves:
        terminalKind === 'solved' ? (args.missingMoves?.() ?? []) : [],
      terminalKind,
      scorePermille,
      followedLine:
        terminalKind === 'solved' ? args.followedLine?.() : undefined,
    });
  };

  return { appendInteraction, finalizePlay };
}
