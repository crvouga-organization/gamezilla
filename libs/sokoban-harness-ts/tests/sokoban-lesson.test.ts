import { expect, test } from 'bun:test';
import { sokobanLesson } from '@libs/sokoban-client-ts/sokoban-lesson';
import { reviewSokobanDeadlock } from '@libs/sokoban-shared-ts/sokoban-cues';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import { decodeSokobanPosition } from '@libs/sokoban-shared-ts/sokoban-position';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { present } from '@pkgs/assert-root-shared-ts/present';

function lesson(id: string) {
  const step = present(
    sokobanLesson.find((entry) => entry.id === id),
    id
  );
  return { step, definition: present(step.definition, 'definition') };
}

function stuck(definition: string, state: string): boolean {
  const board = decodeSokobanBoard(definition);
  if (!board.valid) throw new Error('Unreadable lesson board');
  const position = decodeSokobanPosition(board.value, state);
  if (!position.valid) throw new Error('Unreadable lesson position');
  return reviewSokobanDeadlock(board.value, position.value).report.deadlocked;
}

test('the stuck crate lesson opens on a real dead end that only undo solves', () => {
  const { step, definition } = lesson('free-a-stuck-crate');
  const start = step.initial();
  expect(stuck(definition, start)).toBe(true);
  expect(step.play(start, 'd', 0)).toBeNull();

  const freed = present(step.play(start, 'undo', 0), 'undone push');
  expect(stuck(definition, freed)).toBe(false);
  expect(step.reachedGoal?.(freed, 1)).toBe(false);

  expect(step.play(freed, 'u', 1)).toBeNull();
  expect(step.mistakePrompt?.('u', freed, 1)).toContain('wall');

  let position = freed;
  for (const [index, action] of ['l', 'u', 'r', 'r'].entries())
    position = present(step.play(position, action, index + 1), action);
  expect(sokobanPuzzleContent.rules.complete(definition, position)).toBe(true);
  expect(step.reachedGoal?.(position, 5)).toBe(true);
});

test('walking by tap asks for the square behind the crate, then for the crate', () => {
  const { step, definition } = lesson('walk-by-tapping');
  const walk = ['d', 'd', 'r', 'r', 'r', 'u'];
  let position = step.initial();
  for (const [index, action] of walk.entries()) {
    expect(step.nextPrompt?.(position, index)).toContain('behind the crate');
    position = present(step.play(position, action, index), action);
    expect(step.reachedGoal?.(position, index + 1)).toBe(false);
  }
  expect(step.nextPrompt?.(position, walk.length)).toContain('Tap the crate');
  position = present(step.play(position, 'r', walk.length), 'push');
  expect(step.reachedGoal?.(position, walk.length + 1)).toBe(true);
  expect(sokobanPuzzleContent.rules.complete(definition, position)).toBe(true);
});
