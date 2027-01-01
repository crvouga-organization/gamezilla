import { expect, test } from 'bun:test';
import {
  isBook,
  LINE_NAME_LIMIT,
} from '@product/chess-study-client/study-book';
import { EMPTY_NOTE } from '@product/chess-study-client/study-notes';
import { importPgn } from '@product/chess-study-client/study-pgn';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { session, studyView } from './study-view';

async function openLibrary(
  kv: ReturnType<typeof chessSavedKv>,
  viewport = { width: 320, height: 568 }
) {
  const view = studyView(kv, undefined, viewport);
  const click = (name: string) => {
    view.getByRole('button', { name }).click();
    flush();
  };
  const edit = (value: string) => {
    fireEvent.input(view.getByRole('textbox', { name: 'Line name' }), {
      target: { value },
    });
    flush();
  };
  const details = async () => {
    (await view.findByTestId('study-lines')).click();
    flush();
  };
  await details();

  return { view, click, edit, details };
}

test('name and rename a saved variation, reopen it and export only its chess content', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.importStudy(importPgn('1.e4 {Centre} e5 (1...c5)') ?? []);
  flush();
  seed.close();
  const first = await openLibrary(kv);
  try {
    first.click('Name line e4 c5');
    first.edit('   ');
    expect(
      first.view.getByRole('button', { name: 'Save name' })
    ).toBeDisabled();
    first.edit('  Sicilian  ');
    first.click('Save name');
    first.click('Rename Sicilian');
    first.edit('Discard');
    first.click('Cancel');
    first.click('Rename Sicilian');
    expect(first.view.getByRole('textbox', { name: 'Line name' })).toHaveValue(
      'Sicilian'
    );
    first.edit('Sicilian defence');
    fireEvent.keyDown(first.view.getByRole('textbox', { name: 'Line name' }), {
      key: 'Enter',
    });
    flush();
  } finally {
    first.view.unmount();
  }
  const { view, click } = await openLibrary(kv, {
    width: 1280,
    height: 800,
  });
  try {
    click('Resume Sicilian defence');
    await view.openTools('Analysis');
    expect(view.getByText('Jump to a move in Sicilian defence')).toBeTruthy();
    expect(
      view.getByRole('textbox', { name: 'Comment on 1... c5' })
    ).toHaveValue('');
    view.tab('Import/export');
    click('Import or export PGN');
    click('Export current line to PGN field');
    expect(view.getByRole('textbox', { name: 'Study PGN' })).toHaveValue(
      '[Result "*"]\n\n1. e4 {Centre} 1... c5 *'
    );
  } finally {
    view.unmount();
  }
});

test('cancel and confirm removal of an active variation without touching its sibling or practice entry', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.importStudy(importPgn('1.e4 {Centre} e5 (1...c5)') ?? []);
  flush();
  const result = { ...branch('e2e4', 'e7e5'), result: 'solved' as const };
  seed.book.save(result);
  flush();
  seed.close();
  const { view, click } = await openLibrary(kv);
  try {
    click('Remove practice result e4 e5');
    click('Cancel');
    click('Remove line e4 e5');
    click('Cancel');
    click('Resume e4 e5');
    (await view.findByTestId('study-lines')).click();
    flush();
    click('Remove line e4 e5');
    click('Confirm removal');
    expect(view.queryByRole('button', { name: 'Resume e4 e5' })).toBeNull();
    expect(view.getByRole('button', { name: 'Resume e4 c5' })).toBeTruthy();
    view.getByTestId('study-lines-close').click();
    flush();
    await view.openTools('Analysis');
    expect(view.getByText('1... c5')).toBeTruthy();
  } finally {
    view.unmount();
  }
  const after = await session(kv);
  expect(after.book.entries()).toEqual([
    result,
    { ...branch('e2e4', 'c7c5'), notes: { 1: note('Centre') } },
  ]);
  after.close();
});

test('the main extension inherits a name on import, moves, and clearing notes', async () => {
  const { book, close } = await session();
  book.save(branch('e2e4'));
  flush();
  const saved = book.entries()[0];
  if (!saved) throw new Error('missing saved variation');
  book.rename(saved, 'Main');
  flush();
  expect(book.importStudy(importPgn('1.e4 e5 (1...c5)') ?? [])).toBeUndefined();
  flush();
  const main = branch('e2e4', 'e7e5');
  book.annotate(main, note('Open'));
  flush();
  book.annotate(main, EMPTY_NOTE);
  flush();
  book.save(branch('e2e4', 'e7e5', 'g1f3'));
  flush();
  expect(book.entries()).toEqual([
    { ...branch('e2e4', 'e7e5', 'g1f3'), lineName: 'Main' },
    branch('e2e4', 'c7c5'),
  ]);
  close();
});

test('study names are bounded, nonblank and limited to variations', () => {
  for (const lineName of [
    42,
    '  ',
    '',
    'a\nb',
    'x'.repeat(LINE_NAME_LIMIT + 1),
  ])
    expect(isBook([{ ...branch('e2e4'), lineName }])).toBe(false);
  expect(
    isBook([{ ...branch('e2e4'), result: 'retry', lineName: 'Practice' }])
  ).toBe(false);
});

test('undo restores the final line, its notes, name and rehearsal progress', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  const main = branch('e2e4', 'c7c5');
  seed.book.save(main);
  flush();
  const saved = seed.book.entries()[0];
  if (!saved) throw new Error('Missing variation');
  seed.book.rename(saved, 'Sicilian');
  flush();
  seed.book.annotate(main, note('Counterattack', 5));
  flush();
  seed.book.train(main, 'black', 'mastered');
  flush();
  const before = seed.book.entries();
  seed.close();

  const { view, click } = await openLibrary(kv);
  try {
    click('Remove line Sicilian');
    click('Confirm removal');
    expect(view.getByText('Removed line Sicilian.')).toBeTruthy();
    expect(view.queryByRole('searchbox')).toBeNull();
    click('Undo removal');
    expect(view.queryByText('Undo removal')).toBeNull();
    click('Resume Sicilian');
    await view.openTools('Analysis');
    expect(
      view.getByRole('textbox', { name: 'Comment on 1... c5' })
    ).toHaveValue('Counterattack');
  } finally {
    view.unmount();
  }
  const reopened = await session(kv);
  expect(reopened.book.entries()).toEqual(before);
  reopened.close();
});

test('consecutive removals restore the exact order and never overwrite a later edit', async () => {
  const { book, close } = await session();
  try {
    book.importStudy(importPgn('1.e4 {Centre} e5 (1...c5) *\n1.d4 d5 *') ?? []);
    flush();
    book.save({ ...branch('e2e4', 'e7e5'), result: 'solved' });
    flush();
    const original = book.entries();
    const [result, main] = original;
    if (!result || !main) throw new Error('Missing study');
    book.remove(main);
    flush();
    book.remove(result);
    flush();
    expect(book.lastRemoved()).toBe(result);
    book.undoRemoval();
    flush();
    expect(book.lastRemoved()).toBe(main);
    book.undoRemoval();
    flush();
    expect(book.entries()).toEqual(original);
    book.remove(main);
    flush();
    book.annotate(branch('e2e4'), note('Updated idea'));
    flush();
    expect(book.lastRemoved()).toBeUndefined();
    book.undoRemoval();
    flush();
    expect(book.entries()).toEqual([
      result,
      { ...branch('e2e4', 'c7c5'), notes: { 1: note('Updated idea') } },
      branch('d2d4', 'd7d5'),
    ]);
  } finally {
    close();
  }
});

test('undo history is private to the open study', async () => {
  const kv = chessSavedKv({});
  const first = await session(kv);
  first.book.save(branch('e2e4'));
  flush();
  const saved = first.book.entries()[0];
  if (!saved) throw new Error('Missing variation');
  first.book.remove(saved);
  flush();
  expect(first.book.lastRemoved()).toBe(saved);
  const other = await session();
  expect(other.book.lastRemoved()).toBeUndefined();
  other.close();
  first.close();
  const reopened = await session(kv);
  expect(reopened.book.lastRemoved()).toBeUndefined();
  expect(reopened.book.entries()).toEqual([]);
  reopened.close();
});
