import { expect } from 'bun:test';
import type { PuzzleHeard } from '@product/chess-puzzle-harness/puzzle-keyboard';
import {
  listenToTheApp,
  playPuzzleMoveWithKeyboard,
  readPuzzleHeard,
} from '@product/chess-puzzle-harness/puzzle-keyboard';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { SETTLE_MS, uciOf, waitSolverToMove } from './puzzle-world';

async function hears(
  w: HarnessWorld,
  actor: Actor,
  words: readonly string[]
): Promise<PuzzleHeard> {
  await w.s.apply(focusActor, actor);
  const heard = await w.s.until((surf) => readPuzzleHeard(surf, actor), {
    maxMs: SETTLE_MS,
    pred: (now) => words.every((word) => now.words.includes(word)),
  });
  expect(heard.problems).toEqual([]);
  return heard;
}

function spoken(move: string): string {
  const uci = uciOf(move);
  return `${uci.slice(0, 2)} to ${uci.slice(2, 4)}`;
}

Given('{actor} is listening to the app', async (w, actor: Actor) => {
  await w.s.apply(listenToTheApp, actor);
});

Then(
  '{actor} hears the setup move {word}',
  async (w, actor: Actor, move: string) => {
    await hears(w, actor, ['Setup move', spoken(move)]);
  }
);

Then(
  '{actor} hears that {word} is to move',
  async (w, actor: Actor, side: string) => {
    await hears(w, actor, [`${side} to move`]);
  }
);

Then(
  "{actor} hears the opponent's reply {word}",
  async (w, actor: Actor, move: string) => {
    await hears(w, actor, ["Opponent's reply", spoken(move)]);
  }
);

Then(
  '{actor} hears the hint names the {word} on {word}',
  async (w, actor: Actor, piece: string, square: string) => {
    await hears(w, actor, ['Hint', `${piece} on ${square}`]);
  }
);

Given(
  '{actor} has played {word} with the keyboard',
  async (w, actor: Actor, move: string) => {
    await waitSolverToMove(w, actor);
    await w.s.apply(playPuzzleMoveWithKeyboard, actor, uciOf(move));
  }
);

When(
  '{actor} plays the move {word} with the keyboard',
  async (w, actor: Actor, move: string) => {
    await waitSolverToMove(w, actor);
    await w.s.apply(playPuzzleMoveWithKeyboard, actor, uciOf(move));
  }
);
