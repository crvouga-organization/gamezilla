import { PUZZLE_CANDIDATE_LIMIT } from '@product/game-puzzle-shared/puzzle-feed-selection';
import type { PuzzleChallengeEntry } from './puzzle-challenge';
import type { PuzzleChallengeRun } from './use-puzzle-challenge-history';

function fingerprint(puzzle: PuzzleChallengeEntry) {
  const { id, start, line, position, idx, solverSide } = puzzle;
  const text = JSON.stringify([id, start, line, position, idx, solverSide]);
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    hash = BigInt.asUintN(
      64,
      (hash ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n
    );
  }
  return hash.toString(16).padStart(16, '0');
}

export function missedReferences(puzzles: readonly PuzzleChallengeEntry[]) {
  return puzzles.slice(0, PUZZLE_CANDIDATE_LIMIT).map(fingerprint);
}

export function readMisses(value: unknown, count: number): string[] {
  if (
    !Array.isArray(value) ||
    value.length > Math.min(count, PUZZLE_CANDIDATE_LIMIT)
  )
    return [];
  const valid = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && /^[0-9a-f]{16}$/.test(item))
      valid.add(item);
  }
  return [...valid];
}

export function indexPuzzleChallengeEntries(
  bank: readonly PuzzleChallengeEntry[]
): ReadonlyMap<string, PuzzleChallengeEntry> {
  return new Map(bank.map((puzzle) => [fingerprint(puzzle), puzzle]));
}

export function retryPuzzles(
  run: PuzzleChallengeRun,
  available: ReadonlyMap<string, PuzzleChallengeEntry>
): readonly PuzzleChallengeEntry[] {
  const misses = readMisses(run.misses, run.wrong + run.skipped);
  const puzzles: PuzzleChallengeEntry[] = [];
  for (const ref of misses) {
    const puzzle = available.get(ref);
    if (puzzle) puzzles.push(puzzle);
  }
  return puzzles;
}
