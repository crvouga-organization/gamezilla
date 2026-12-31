import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { chessGameShared } from '@product/chess-game-shared/chess-game';
import { chessCourse } from '@product/chess-root-client/chess-course';
import { chessLesson } from '@product/chess-root-client/chess-lesson';
import type {
  LessonStep,
  TurnLessonMove,
  TurnLessonPlan,
} from '@product/how-to-play-client/lesson';

const rules = chessGameShared.turnGame.rules;

function checkFeedback(
  step: LessonStep,
  turn: TurnLessonMove,
  position: string,
  index: number
) {
  const legal = rules.legal(position);
  const accepted = [turn.action, ...(turn.alternatives ?? [])];
  for (const move of Object.keys(turn.mistakes ?? {})) {
    expect(legal).toContain(move);
    expect(accepted).not.toContain(move);
  }
  for (const move of legal) {
    if (accepted.includes(move)) continue;
    expect(step.play(position, move, index)).toBeNull();
    expect(step.mistakePrompt?.(move, position, index)?.trim()).toBeTruthy();
  }
}

function checkPlan(script: TurnLessonPlan, step: LessonStep): string | null {
  expect(step.id).toBe(script.id);
  expect(script.id).toMatch(/^[a-z][a-z0-9-]{0,63}$/);
  if (script.startPosition !== undefined) expect(script.before).toHaveLength(0);
  let position = script.startPosition ?? rules.initial();
  let history = '';
  let reason: string | null = null;
  expect(rules.recognizes(position)).toBe(true);
  function play(move: string) {
    expect(reason).toBeNull();
    expect(rules.legal(position)).toContain(move);
    const after = present(rules.play(position, move, history, []), move);
    expect(rules.recognizes(after.position)).toBe(true);
    position = after.position;
    history = after.history;
    reason = after.reason;
  }
  for (const move of script.before) play(move);
  expect(step.initial()).toBe(position);
  for (const [index, turn] of script.turns.entries()) {
    const last = index === script.turns.length - 1;
    expect(position.split(' ')[1]).toBe('w');
    const legal = rules.legal(position);
    checkFeedback(step, turn, position, index);
    for (const move of turn.alternatives ?? []) {
      expect(last).toBe(true);
      expect(turn.reply).toBeUndefined();
      expect(legal).toContain(move);
      const after = present(rules.play(position, move, history, []), move);
      expect(rules.recognizes(after.position)).toBe(true);
      expect(step.play(position, move, index)).toBe(after.position);
      expect(step.reachedGoal?.(after.position, index + 1)).toBe(true);
    }
    const expected = step.play(position, turn.action, index);
    play(turn.action);
    if (turn.reply !== undefined) play(turn.reply);
    expect(expected).toBe(position);
    expect(step.reachedGoal?.(position, index + 1)).toBe(last);
  }
  expect(winsAtOnce(position, history), `${script.id} loses`).toEqual([]);
  return reason;
}

function winsAtOnce(position: string, history: string) {
  return rules
    .legal(position)
    .filter(
      (move) => rules.play(position, move, history, [])?.reason === 'checkmate'
    );
}

test('every chess lesson has a unique, synced key and one checked script', () => {
  expect(new Set(chessLesson.map((step) => step.id)).size).toBe(
    chessCourse.length
  );
  expect(chessLesson).toHaveLength(chessCourse.length);
});

// regression: fork-lesson-ended-one-move-from-losing
for (const [index, script] of chessCourse.entries()) {
  test(`legal setup, replies, feedback and solution for ${script.id}`, () => {
    const result = checkPlan(script, present(chessLesson[index], script.id));
    if (script.id === 'save-a-draw') expect(result).toBe('repetition');
  });
}
