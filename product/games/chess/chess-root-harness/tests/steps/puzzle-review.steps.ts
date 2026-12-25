import { expect } from 'bun:test';
import { readLocalPuzzleRow } from '@product/chess-puzzle-harness/chess-puzzle-data';
import {
  openPuzzleReviewFromLog,
  readPuzzleReviewMoves,
} from '@product/game-session-harness/puzzle-review-records';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { remember } from '@product/test-world-harness/spec-world';
import { currentPuzzle, ensureStatsOpen, required } from './puzzle-world';

const reviewedKey = (actor: Actor) => `reviewedLine:${actor}`;

async function openReview(w: HarnessWorld, actor: Actor): Promise<void> {
  const puzzle = currentPuzzle(w, actor);
  const row = required(
    await w.s.read(readLocalPuzzleRow, actor, puzzle),
    `${actor}'s copy of puzzle ${puzzle}`
  );
  remember(w, reviewedKey(actor), row);
  await ensureStatsOpen(w, actor);
  await w.s.apply(openPuzzleReviewFromLog, actor, puzzle);
}

When(
  "{actor} opens the puzzle's review from their game log",
  async (w, actor: Actor) => {
    await openReview(w, actor);
  }
);

Then(
  "{actor}'s review lists the moves {string}",
  async (w, actor: Actor, moves: string) => {
    expect(await w.s.read(readPuzzleReviewMoves, actor)).toEqual(
      moves.split(',').map((move) => move.trim())
    );
  }
);
