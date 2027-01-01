import { expect } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { quoridorGuide } from '@product/quoridor-client/quoridor-review';
import {
  movePracticePawn,
  openFirstPracticeLesson,
  practiceMoveFinished,
  practiceOpening,
} from '@product/quoridor-harness/quoridor-lesson-actions';
import { evaluateQuoridor } from '@product/quoridor-shared/quoridor-bot';
import {
  solvesQuoridorRetry,
  trialStart,
} from '@product/quoridor-shared/quoridor-training';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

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

Given(
  'Alice is retrying a Classic Quoridor jump with {word} suggested',
  (w, expected: string) => {
    w.memo.set('jump-retry', expected);
  }
);
When(
  'Alice moves to {word} instead in her Quoridor retry',
  (w, move: string) => {
    const expected = w.memo.get('jump-retry');
    if (typeof expected !== 'string') throw new Error('Missing jump retry');
    const ranked = evaluateQuoridor(trialStart('classic', 'jump'));
    expect(ranked[0]?.action).toBe(expected);
    w.memo.set('jump-solved', solvesQuoridorRetry(ranked, expected, move));
  }
);
Then('the retry accepts her equally strong setup', (w) => {
  expect(w.memo.get('jump-solved')).toBe(true);
});
Then('the slower setup remains unsolved after the retry', (w) => {
  expect(w.memo.get('jump-solved')).toBe(false);
});

When('Alice requests each hint for her Quoridor retry', (w) => {
  const target = w.memo.get('jump-retry');
  if (typeof target !== 'string') throw new Error('Missing jump retry');
  const game = trialStart('classic', 'jump');
  const clues = quoridorGuide(game, evaluateQuoridor(game), target);
  if (!clues) throw new Error('Missing Quoridor hints');
  w.memo.set(
    'jump-marks',
    clues.steps.map((step) => step.cells)
  );
});
Then(
  'the hints narrow from an area to her pawn on d7 and finally the suggested e7',
  (w) => {
    expect(w.memo.get('jump-marks')).toEqual([
      expect.arrayContaining(['d7', 'e7']),
      ['d7'],
      ['e7'],
    ]);
  }
);
