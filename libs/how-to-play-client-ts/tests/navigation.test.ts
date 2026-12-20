import { expect, test } from 'bun:test';
import { matchingLessonIds, nextIncompleteStep } from '../src/navigation';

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

const titled = [
  { id: 'a', title: () => 'Move the rook' },
  { id: 'b', title: () => 'Move the king' },
  { id: 'c', title: () => 'Rook checkmate' },
  { id: 'd', title: () => 'Two rook checkmate' },
];

test('search matches words in displayed titles and preserves course order', () => {
  expect([
    ...matchingLessonIds(titled, progress(), '  CHECK   rook ', 'all'),
  ]).toEqual(['c', 'd']);
  expect(matchingLessonIds(titled, progress(), 'queen', 'all').size).toBe(0);
  expect(matchingLessonIds(titled, progress('a'), '  ', 'all').size).toBe(4);
});

test('unfinished search leaves continue and wraparound on the whole course', () => {
  const saved = progress('a', 'c');
  expect([...matchingLessonIds(titled, saved, '', 'unfinished')]).toEqual([
    'b',
    'd',
  ]);
  expect([...matchingLessonIds(titled, saved, 'rook', 'unfinished')]).toEqual([
    'd',
  ]);
  expect(nextIncompleteStep(titled, saved)?.id).toBe('b');
  expect(nextIncompleteStep(titled, saved, 3)?.id).toBe('b');
});
