import { expect, test } from 'bun:test';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { isBook, LINE_NAME_LIMIT } from '../src/study-book';
import { EMPTY_NOTE } from '../src/study-notes';
import { importPgn } from '../src/study-pgn';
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
  view.getByText(/^Saved lines/).click();
  flush();
  return { view, click, edit, details };
}

test('name and rename a saved variation, reopen it and export only its chess content', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.importLines(importPgn('1.e4 {Centre} e5 (1...c5)') ?? []);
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
  const { view, click, details } = await openLibrary(kv, {
    width: 1280,
    height: 800,
  });
  try {
    click('Resume Sicilian defence');
    await details();
    expect(view.getByText('Jump to a move in Sicilian defence')).toBeTruthy();
    expect(
      view.getByRole('textbox', { name: 'Comment on 1... c5' })
    ).toHaveValue('');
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
  seed.book.importLines(importPgn('1.e4 {Centre} e5 (1...c5)') ?? []);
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
    click('1... e5');
    click('Remove line e4 e5');
    click('Confirm removal');
    expect(view.queryByRole('button', { name: 'Resume e4 e5' })).toBeNull();
    expect(view.getByRole('button', { name: 'Resume e4 c5' })).toBeTruthy();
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
  expect(book.importLines(importPgn('1.e4 e5 (1...c5)') ?? [])).toBe(true);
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
