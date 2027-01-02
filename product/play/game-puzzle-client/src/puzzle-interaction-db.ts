import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import type { CreateId } from '@platform/uuid-shared/create-id';
import {
  type AppendPuzzleInteractionInput,
  appendPuzzleInteractionMutation,
} from '@product/game-puzzle-shared/append-puzzle-interaction-mutation';
import {
  PUZZLE_INTERACTION_KIND,
  type PuzzleOutcomeKind,
} from '@product/game-puzzle-shared/interaction-entities';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';

function mutationRejected(
  mutation: string,
  failures: readonly { readonly message?: string | undefined }[]
): Error {
  const detail = failures
    .map((f) => f.message)
    .filter((m): m is string => typeof m === 'string' && m.length > 0)
    .join('; ');
  return new Error(
    `${mutation} rejected${detail.length > 0 ? `: ${detail}` : ''}`
  );
}

const recordPuzzleOpened = {
  ...appendPuzzleInteractionMutation,
  startedByApp: true,
};

export type FinalizePlayInput = {
  readonly attemptKey: string;
  readonly ownerId: string;
  readonly puzzleId: string;
  readonly puzzleRating: number;
  readonly puzzleRatingDeviation: number;
  readonly solveIdx: number;
  readonly terminalKind: PuzzleOutcomeKind;
  readonly scorePermille: 0 | 500 | 1000;
  readonly followedLine?: string | undefined;
  readonly chargeQuota?: boolean | undefined;
};

export class PuzzleInteractionDb {
  constructor(
    private readonly mutationClient: MutationClient,
    private readonly createId: CreateId
  ) {}

  async appendRow(args: AppendPuzzleInteractionInput): Promise<void> {
    const result = await this.mutationClient.mutate(
      args.kind === PUZZLE_INTERACTION_KIND.started
        ? recordPuzzleOpened
        : appendPuzzleInteractionMutation,
      { interactionId: this.createId(), ...args }
    );
    if (!result.ok) {
      throw mutationRejected('appendPuzzleInteraction', result.failures);
    }
  }

  async #rateAttempt(args: {
    attemptKey: string;
    solveIdx: number;
    ownerId: string;
    puzzleId: string;
    puzzleRating: number;
    puzzleRatingDeviation: number;
    outcome: PuzzleOutcomeKind;
    scorePermille: number;
    followedLine?: string | undefined;
    chargeQuota?: boolean | undefined;
  }): Promise<void> {
    const result = await this.mutationClient.mutate(
      ratePuzzleAttemptMutation,
      {
        attemptKey: args.attemptKey,
        solveIdx: args.solveIdx,
        ownerId: args.ownerId,
        puzzleId: args.puzzleId,
        puzzleRating: args.puzzleRating,
        puzzleRatingDeviation: args.puzzleRatingDeviation,
        outcome: args.outcome,
        scorePermille: args.scorePermille,
        followedLine: args.followedLine,
        ...(args.chargeQuota === true ? { chargeQuota: true } : {}),
      }
    );
    if (!result.ok) {
      throw mutationRejected('ratePuzzleAttempt', result.failures);
    }
  }

  async finalizeRatedAttempt(args: FinalizePlayInput): Promise<void> {
    await Promise.resolve();
    await this.#rateAttempt({
      attemptKey: args.attemptKey,
      solveIdx: args.solveIdx,
      ownerId: args.ownerId,
      puzzleId: args.puzzleId,
      puzzleRating: args.puzzleRating,
      puzzleRatingDeviation: args.puzzleRatingDeviation,
      outcome: args.terminalKind,
      scorePermille: args.scorePermille,
      followedLine: args.followedLine,
      chargeQuota: args.chargeQuota,
    });
  }
}
