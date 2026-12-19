import { expect, test } from 'bun:test';
import { nextIncompleteStep } from '../src/navigation';

const course = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
const progress = (...done: string[]) => ({
  completed: (id: string) => done.includes(id),
});

test('the syllabus starts at the first unfinished lesson', () => {
  expect(nextIncompleteStep(course, progress())?.id).toBe('a');
  expect(nextIncompleteStep(course, progress('a', 'c'))?.id).toBe('b');
  expect(nextIncompleteStep(course, progress('a', 'b', 'c'))?.id).toBe('d');
});

test('continue prefers later unfinished lessons and skips completed ones', () => {
  expect(nextIncompleteStep(course, progress(), 1)?.id).toBe('c');
  expect(nextIncompleteStep(course, progress('c'), 1)?.id).toBe('d');
});

test('continue wraps to missed lessons after the last unfinished section', () => {
  expect(nextIncompleteStep(course, progress('a'), 3)?.id).toBe('b');
  expect(nextIncompleteStep(course, progress('b', 'd'), 2)?.id).toBe('a');
});

test('finishing the course returns to the syllabus even before saving', () => {
  expect(
    nextIncompleteStep(course, progress('a', 'c', 'd'), 1)
  ).toBeUndefined();
  expect(
    nextIncompleteStep(course, progress('a', 'b', 'c', 'd'), 1)
  ).toBeUndefined();
});
