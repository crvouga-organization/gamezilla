import { compareCodeUnit } from './code-unit-compare';
import type {
  PuzzleInteractionRow,
  PuzzleOutcomeKind,
} from './interaction-entities';
import { isOutcomeKind, PUZZLE_INTERACTION_KIND } from './interaction-entities';

export function sliceCurrentPlay(
  interactions: readonly PuzzleInteractionRow[],
  puzzleId: string
): readonly PuzzleInteractionRow[] {
  const forPuzzle = interactions.filter((r) => r.puzzleId === puzzleId);
  let startIdx = -1;
  for (let i = forPuzzle.length - 1; i >= 0; i -= 1) {
    const row = forPuzzle[i];
    if (row !== undefined && row.kind === PUZZLE_INTERACTION_KIND.started) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) return [];
  return forPuzzle.slice(startIdx);
}

export function deriveCurrentPlayCounts(
  interactions: readonly PuzzleInteractionRow[],
  puzzleId: string
): { hintsUsed: number; wrongMoves: number } {
  const play = sliceCurrentPlay(interactions, puzzleId);
  let hintsUsed = 0;
  let wrongMoves = 0;
  for (const row of play) {
    if (row.kind === PUZZLE_INTERACTION_KIND.usedHint) hintsUsed += 1;
    if (row.kind === PUZZLE_INTERACTION_KIND.moved && row.correct === false) {
      wrongMoves += 1;
    }
  }
  return { hintsUsed, wrongMoves };
}

export function playOutcome(
  play: readonly PuzzleInteractionRow[]
): (PuzzleInteractionRow & { readonly kind: PuzzleOutcomeKind }) | null {
  return (
    play.find(
      (
        r
      ): r is PuzzleInteractionRow & {
        readonly kind: PuzzleOutcomeKind;
      } => isOutcomeKind(r.kind)
    ) ?? null
  );
}

export function deriveOutcomeScore(
  play: readonly PuzzleInteractionRow[]
): 0 | 0.5 | 1 {
  const outcomeAt = play.findIndex((r) => isOutcomeKind(r.kind));
  const outcome = play[outcomeAt];
  if (outcome === undefined) return 0;
  const before = play.slice(0, outcomeAt + 1);
  const { hintsUsed, wrongMoves } = deriveCurrentPlayCounts(
    before,
    outcome.puzzleId
  );
  if (outcome.kind === PUZZLE_INTERACTION_KIND.solved) {
    return hintsUsed === 0 && wrongMoves === 0 ? 1 : 0.5;
  }
  if (outcome.kind === PUZZLE_INTERACTION_KIND.failed && wrongMoves > 0) {
    return 0.5;
  }
  return 0;
}

function firstOutcomes(
  interactions: readonly PuzzleInteractionRow[]
): readonly PuzzleInteractionRow[] {
  const first = new Map<string, PuzzleInteractionRow>();
  for (const row of [...interactions].sort((a, b) =>
    compareCodeUnit(a.at, b.at)
  )) {
    if (isOutcomeKind(row.kind) && !first.has(row.puzzleId))
      first.set(row.puzzleId, row);
  }
  return [...first.values()];
}

export function deriveCurrentStreak(
  interactions: readonly PuzzleInteractionRow[]
): number {
  const outcomes = firstOutcomes(interactions);
  const lastMiss = outcomes.findLastIndex(
    (row) => row.kind !== PUZZLE_INTERACTION_KIND.solved
  );
  return outcomes.length - 1 - lastMiss;
}

export function hasPlayOutcome(
  interactions: readonly PuzzleInteractionRow[],
  puzzleId: string
): boolean {
  return playOutcome(sliceCurrentPlay(interactions, puzzleId)) !== null;
}

export function hasPendingPlay(
  interactions: readonly PuzzleInteractionRow[],
  puzzleId: string
): boolean {
  const play = sliceCurrentPlay(interactions, puzzleId);
  return play.length > 0 && playOutcome(play) === null;
}
