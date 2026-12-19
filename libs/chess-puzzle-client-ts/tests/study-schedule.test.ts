import { expect, test } from 'bun:test';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { type Entry, isBook } from '../src/study-book';
import { branch, note } from './study-fixture';
import { session, studyView } from './study-view';

const day = 86_400_000;
const line = branch('e2e4', 'c7c5');
const key = asKeyword('chess.study/lines-v1');

test('clean recalls space reviews from actual completion and cap at thirty days', async () => {
  const { book, clock, close } = await session();
  try {
    book.save(line);
    for (const days of [1, 3, 7, 14, 30, 30] as const) {
      book.train(line, 'black', 'mastered');
      flush();
      const due = clock.now() + days * day;
      const entries = book.entries();
      expect(entries[0]?.schedule).toEqual({ black: { days, due } });
      expect(isBook(entries)).toBe(true);
      clock.set(due - 1);
      book.train(line, 'black', 'mastered');
      flush();
      expect(book.entries()).toBe(entries);
      clock.advance(101);
    }
  } finally {
    close();
  }
});

test('an assisted attempt resets only its side and note imports keep the schedule', async () => {
  const { book, clock, close } = await session();
  try {
    book.save(line);
    book.train(line, 'white', 'mastered');
    book.train(line, 'black', 'mastered');
    clock.advance(day);
    book.train(line, 'black', 'mastered');
    book.train(line, 'black', 'review');
    flush();
    const missed = book.entries()[0];
    expect(missed?.training).toEqual({ white: 'mastered', black: 'review' });
    expect(missed?.schedule).toEqual({ white: { days: 1, due: day } });
    clock.advance(day);
    book.train(line, 'black', 'mastered');
    expect(book.importLines([{ ...line, notes: { 1: note('Centre') } }])).toBe(
      true
    );
    flush();
    expect(book.entries()[0]?.schedule).toEqual({
      white: { days: 1, due: day },
      black: { days: 1, due: 3 * day },
    });
  } finally {
    close();
  }
});

const previous: Entry = {
  ...line,
  training: { white: 'mastered', black: 'review' },
};

test('legacy mastery remains visible and enters the queue without a fabricated date', async () => {
  const kv = chessSavedKv({});
  await kv.put(key, { [asKeyword('chess.study/entries')]: [previous] });
  const view = studyView(kv);
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    expect(view.getByText('White · 1 mastered · 1 to review')).toBeTruthy();
    expect(view.getByText('Review as White')).toBeTruthy();
    expect(view.getByText('Review as Black')).toBeTruthy();
    expect(view.queryByText(/^Next review ·/)).toBeNull();
  } finally {
    view.unmount();
  }
});

test('invalid schedules cannot replace saved lines', () => {
  for (const schedule of [
    { white: { days: 2, due: day } },
    { white: { days: 1, due: -1 } },
    { white: { days: 1, due: Number.NaN } },
    { red: { days: 1, due: day } },
    { black: { days: 1, due: day } },
    null,
    [],
  ])
    expect(isBook([{ ...previous, schedule }])).toBe(false);
});
