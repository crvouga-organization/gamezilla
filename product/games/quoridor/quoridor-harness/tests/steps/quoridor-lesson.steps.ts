import { expect } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import {
  movePracticePawn,
  openFirstPracticeLesson,
  practiceMoveFinished,
  practiceOpening,
} from '@product/quoridor-harness/quoridor-lesson-actions';
import { startSpace } from '@product/spaces-harness/space-actions';

async function chooseClassic(w: HarnessWorld, actor: string) {
  await w.s.apply(startSpace, actor);
  await w.s.apply(pickGame, actor, 'quoridor');
}
Given('{actor} has chosen Classic Quoridor for her space', chooseClassic);
Given("{actor} is practising South's first move", async (w, actor: string) => {
  await chooseClassic(w, actor);
  await w.s.apply(openGameChoice, actor, 'how-to-play');
  await w.s.apply(openFirstPracticeLesson, actor);
});
When('{actor} opens its lesson', async (w, actor: string) => {
  await w.s.apply(openGameChoice, actor, 'how-to-play');
  await w.s.apply(openFirstPracticeLesson, actor);
});
When(
  '{actor} moves the practice pawn to {word}',
  async (w, actor: string, cell: string) => {
    await w.s.apply(movePracticePawn, actor, cell);
  }
);
async function expectOpening(w: HarnessWorld, actor: string) {
  const opening = await w.s.read(practiceOpening, actor);
  expect(opening.pawn).toContain('South red circle');
  expect(opening.forward).toBe('false');
  expect(opening.next).toBe(false);
}
Then(
  "{actor} can move South's pawn from e1 to e2 on the practice board",
  expectOpening
);
Then("{actor} can still try South's forward move from e1", expectOpening);
Then(
  '{actor} can continue to the lesson on placing a wall',
  async (w, actor: string) => {
    expect(await w.s.read(practiceMoveFinished, actor)).toBe(true);
  }
);
