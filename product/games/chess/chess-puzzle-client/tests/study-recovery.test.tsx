import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { startRun } from '@product/chess-puzzle-shared/study-run';
import { importPgn } from '@product/chess-study-client/study-pgn';
import { fireEvent, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { session, studyView } from './study-view';

const key = asKeyword('chess.study/lines-v1');

test('Done waits for the latest import and requires explicit exit if saving fails', async () => {
  const kv = chessSavedKv({});
  const pending = Promise.withResolvers<void>();
  let exits = 0;
  const view = studyView(
    {
      ...kv,
      put: (input, value) =>
        input === key ? pending.promise : kv.put(input, value),
    },
    undefined,
    undefined,
    {
      onExit: () => {
        exits += 1;
      },
    }
  );
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    view.getByText('Import or export PGN').click();
    flush();
    fireEvent.input(view.getByRole('textbox', { name: 'Study PGN' }), {
      target: { value: '1. e4 e5' },
    });
    flush();
    view.getByText('Import and analyze').click();
    flush();
    view.getByRole('button', { name: 'Done' }).click();
    flush();
    expect(exits).toBe(0);
    pending.reject(new Error('Storage full'));
    const leave = await view.findByRole('button', {
      name: 'Leave without saving',
    });
    expect(exits).toBe(0);
    leave.click();
    flush();
    expect(exits).toBe(1);
  } finally {
    view.unmount();
  }
});

test('a closed study cannot undo a removal over a new study on the same device', async () => {
  const kv = chessSavedKv({});
  const first = await session(kv);
  first.book.save(branch('e2e4'));
  flush();
  const saved = first.book.entries()[0];
  if (!saved) throw new Error('Missing line');
  first.book.remove(saved);
  flush();
  first.close();
  const second = await session(kv);
  second.book.save(branch('d2d4'));
  flush();
  first.book.undoRemoval();
  flush();
  second.close();
  const current = await session(kv);
  try {
    expect(current.book.entries()).toEqual([branch('d2d4')]);
  } finally {
    current.close();
  }
});

test('a conflicting or identical import preserves undo until a new line replaces the removal', async () => {
  const { book, close } = await session();
  const load = (pgn: string) => book.importStudy(importPgn(pgn) ?? []);
  try {
    expect(load('1.e4 {Centre} e5 (1...c5)')).toBeUndefined();
    flush();
    const first = book.entries()[0];
    if (!first) throw new Error('Missing line');
    book.remove(first);
    flush();
    expect(load('1.e4 {Conflict} e5')).toBe('conflict');
    flush();
    expect(book.lastRemoved()).toBe(first);
    expect(load('1.e4 {Centre} c5')).toBeUndefined();
    flush();
    expect(book.lastRemoved()).toBe(first);
    expect(load('1.e4 e5 {New idea}')).toBeUndefined();
    flush();
    expect(book.lastRemoved()).toBeUndefined();
    book.undoRemoval();
    flush();
    expect(book.entries()).toEqual([
      {
        ...branch('e2e4', 'e7e5'),
        notes: { 1: note('Centre'), 2: note('New idea') },
      },
      { ...branch('e2e4', 'c7c5'), notes: { 1: note('Centre') } },
    ]);
  } finally {
    close();
  }
});

test('a failed load protects saved lines until the player retries', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.save(branch('e2e4'));
  flush();
  seed.close();
  let blocked = true;
  const view = studyView({
    ...kv,
    get: (input) =>
      blocked && input === key
        ? Promise.reject(new Error('Storage unavailable'))
        : kv.get(input),
  });
  try {
    const retry = await view.findByRole('button', { name: 'Retry loading' });
    expect(view.queryByTestId('study-lines')).toBeNull();
    blocked = false;
    retry.click();
    flush();
    (await view.findByTestId('study-lines')).click();
    flush();
    expect(view.getByText('1. e4')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('a failed comment save stays editable and retries the latest text before exit', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.save(branch('e2e4'));
  flush();
  seed.close();
  let blocked = true;
  const view = studyView({
    ...kv,
    put: (input, value) =>
      blocked && input === key
        ? Promise.reject(new Error('Storage full'))
        : kv.put(input, value),
  });
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    view.getByText('1. e4').click();
    flush();
    const field = view.getByRole('textbox', { name: 'Comment on 1. e4' });
    fireEvent.input(field, { target: { value: 'Draft' } });
    flush();
    const retry = await view.findByRole('button', { name: 'Retry save' });
    expect(view.queryByText(/latest 48 lines/)).toBeNull();
    fireEvent.input(field, { target: { value: 'Final note' } });
    flush();
    blocked = false;
    retry.click();
    flush();
    await waitFor(() => expect(view.queryByText('Retry save')).toBeNull());
    expect(field).toHaveValue('Final note');
  } finally {
    view.unmount();
  }
  const after = await session(kv);
  try {
    expect(after.book.entries()[0]?.notes?.[1]).toEqual(note('Final note'));
  } finally {
    after.close();
  }
});

test('line saves in a single render batch retain every variation and the latest note', async () => {
  const kv = chessSavedKv({});
  const first = await session(kv);
  const main = branch('e2e4', 'e7e5');
  const other = branch('e2e4', 'c7c5');
  const centre = note('Centre', 1);
  const expected = [
    branch('d2d4'),
    { ...other, notes: { 1: centre } },
    { ...main, notes: { 1: centre } },
  ];
  try {
    first.book.save(main);
    flush();
    first.book.annotate(branch('e2e4'), centre);
    first.book.save(other);
    first.book.save(branch('d2d4'));
    flush();
    expect(first.book.entries()).toEqual(expected);
  } finally {
    first.close();
  }
  const reopened = await session(kv);
  try {
    expect(reopened.book.entries()).toEqual(expected);
  } finally {
    reopened.close();
  }
});

test('an import immediately after undo checks the restored notes and keeps the restored line', async () => {
  const { book, close } = await session();
  try {
    const main = { ...branch('e2e4'), notes: { 1: note('Centre') } };
    book.save(main);
    flush();
    const saved = book.entries()[0];
    if (!saved) throw new Error('Missing line');
    book.remove(saved);
    flush();
    book.undoRemoval();
    const conflict = { ...main, notes: { 1: note('Different idea') } };
    expect(book.importStudy([conflict])).toBe('conflict');
    expect(book.importStudy([branch('d2d4')])).toBeUndefined();
    flush();
    expect(book.entries()).toEqual([branch('d2d4'), main]);
  } finally {
    close();
  }
});

test('rehearsal updates in the same render batch preserve both sides and annotations', async () => {
  const { book, close } = await session();
  try {
    const line = branch('e2e4', 'c7c5');
    book.save(line);
    flush();
    book.annotate(line, note('Counterattack'));
    book.train(line, 'white', 'review');
    book.train(line, 'black', 'mastered');
    flush();
    expect(book.entries()).toEqual([
      {
        ...line,
        notes: { 2: note('Counterattack') },
        training: { white: 'review', black: 'mastered' },
        schedule: { black: { days: 1, due: 86_400_000 } },
      },
    ]);
  } finally {
    close();
  }
});

test('challenge records persist independently of practice mastery and lower scores', async () => {
  const kv = chessSavedKv({});
  const first = await session(kv);
  const record = first.book.runs.record;
  record({ ...startRun('timed', 0), correct: 3, streak: 2 });
  record({ ...startRun('timed', 0), correct: 1, streak: 1 });
  record({ ...startRun('survival', 0), correct: 4, streak: 4 });
  record({ ...startRun('daily', 86400000), correct: 1, streak: 1 });
  flush();
  first.close();
  const again = await session(kv);
  await waitFor(() =>
    expect(again.book.runs.best()).toEqual({
      timed: 3,
      survival: 4,
      daily: 1,
      streak: 4,
    })
  );
  expect(again.book.entries()).toHaveLength(0);
  again.close();
});

// regression: daily-tactic-note-outlives-its-day
test('the note about the solved daily tactic ends with its day on an open screen', async () => {
  const kv = chessSavedKv({});
  const first = await session(kv);
  first.book.runs.record({ ...startRun('daily', 0), correct: 1, streak: 1 });
  flush();
  first.close();
  const view = studyView(kv);
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    expect(await view.findByText('Daily tactic solved')).toBeTruthy();
    view.clock.advance(86_400_000);
    flush();
    expect(view.queryByText('Daily tactic solved')).toBeNull();
    expect(view.getByText('Daily tactic')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('a short line stays editable alongside a 257-ply line from the v1 study book', async () => {
  const kv = chessSavedKv({});
  const long = branch(
    ...Array<string[]>(64).fill(['g1f3', 'g8f6', 'f3g1', 'f6g8']).flat(),
    'e2e4'
  );
  const short = branch('d2d4');
  await kv.put(key, { [asKeyword('chess.study/entries')]: [long, short] });
  const first = await session(kv);
  try {
    expect(first.book.entries()).toEqual([long, short]);
    first.book.annotate(short, note('Queen pawn'));
    flush();
  } finally {
    first.close();
  }
  const reopened = await session(kv);
  try {
    expect(reopened.book.entries()).toEqual([
      long,
      { ...short, notes: { 1: note('Queen pawn') } },
    ]);
  } finally {
    reopened.close();
  }
});
