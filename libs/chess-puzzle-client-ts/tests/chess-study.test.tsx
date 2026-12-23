import { describe, expect, test } from 'bun:test';
import { START } from '@libs/chess-study-client-ts/study-lines';
import { EMPTY_NOTE } from '@libs/chess-study-client-ts/study-notes';
import { importPgn } from '@libs/chess-study-client-ts/study-pgn';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, compactGame, notation, note } from './study-fixture';
import { session, studyView } from './study-view';

test('a missed tactic resets the board and a clean retry upgrades mastery across sessions', async () => {
  const kv = chessSavedKv({});
  const { s, book, clock, move, close, solvedCount } = await session(kv);
  book.save({ ...s.line, result: 'retry' });
  expect(book.progress(s.line)).toBeUndefined();
  move('d5b4');
  expect(s.fen()).toBe(s.line.position);
  expect(s.revision()).toBe(1);
  s.reveal();
  flush();
  expect(s.arrow()).toEqual({ from: 'd5', to: 'e7' });
  move('d5e7');
  expect(s.waiting()).toBe(true);
  move('g8h8');
  expect(s.moves()).toHaveLength(1);
  clock.advance(480);
  flush();
  expect(s.path().actions).toEqual(['d5e7', 'g8h8']);
  move('e7c8');
  expect(s.done()).toBe(true);
  expect(book.result(s.line)).toBe('retry');
  expect(book.progress(s.line)).toMatchObject({ clean: 0, attempts: 1 });
  expect(solvedCount()).toBe(0);
  s.reset();
  flush();
  move('d5e7');
  clock.advance(480);
  flush();
  move('e7c8');
  expect(book.result(s.line)).toBe('solved');
  expect(solvedCount()).toBe(1);
  close();
  const again = await session(kv);
  expect(again.book.result(again.s.line)).toBe('solved');
  expect(again.book.progress(again.s.line)).toMatchObject({
    clean: 1,
    attempts: 2,
  });
  again.close();
});
test('reset and exit cancel an automatic reply', async () => {
  const { s, clock, move, close } = await session();
  move('d5e7');
  s.reset();
  flush();
  clock.advance(600);
  flush();
  expect(s.moves()).toHaveLength(0);
  expect(s.interactive()).toBe(true);
  move('d5e7');
  close();
  expect(clock.pendingOneShotCount()).toBe(0);
});
test('rewind and choose between variations without losing either line', async () => {
  const { s, move, close } = await session(chessSavedKv({}), false);
  move('d5e7');
  move('g8h8');
  s.browse('start');
  flush();
  move('d5f6');
  expect(s.status()).toContain('check');
  s.browse('back');
  flush();
  expect(s.choices().map((m) => m.san)).toEqual(['Nf6+', 'Ne7+']);
  move('d5e7');
  expect(s.choices().map((m) => m.san)).toEqual(['Kh8']);
  close();
});

test('jump, fork and follow the selected line even when a newer sibling exists', async () => {
  const { s, book, move, close, solvedCount } = await session(
    chessSavedKv({}),
    false
  );
  move('d5e7');
  move('g8h8');
  move('e7c8');
  const end = s.fen();
  s.jump(1);
  flush();
  expect(s.path().actions).toEqual(['d5e7']);
  expect(s.variation().map(notation)).toEqual(['Ne7+', 'Kh8', 'Nxc8']);
  move('g8f8');
  expect(s.variation().map(notation)).toEqual(['Ne7+', 'Kf8']);
  s.jump(1);
  flush();
  expect(s.choices().map(notation)).toEqual(['Kf8', 'Kh8']);
  move('g8h8');
  s.browse('start');
  flush();
  expect(s.fen()).toBe(s.line.position);
  s.browse('end');
  flush();
  expect(s.fen()).toBe(end);
  expect(book.entries()).toHaveLength(2);
  s.jump(1);
  flush();
  const removed = book
    .entries()
    .find((entry) => entry.actions.includes('g8h8'));
  if (!removed) throw new Error('missing saved line');
  book.remove(removed);
  flush();
  expect(s.variation().map(notation)).toEqual(['Ne7+', 'Kf8']);
  expect(solvedCount()).toBe(0);
  close();
});

test('practice cannot jump into saved analysis or skip an automatic reply', async () => {
  const { s, book, move, clock, close } = await session();
  book.save({ ...s.line, result: 'branch' });
  flush();
  expect(s.variation()).toEqual([]);
  move('d5e7');
  s.jump(0);
  s.browse('end');
  flush();
  expect(s.path().actions).toEqual(['d5e7']);
  clock.advance(480);
  flush();
  expect(s.path().actions).toEqual(['d5e7', 'g8h8']);
  close();
});

test('a stale saved continuation cannot hide a playable sibling', async () => {
  const { s, book, close } = await session(chessSavedKv({}), false);
  book.save({ ...s.line, result: 'branch' });
  flush();
  book.save({ ...s.line, actions: ['d5f6', 'a1a2'], result: 'branch' });
  flush();
  expect(s.choices().map(notation)).toEqual(['Nf6+', 'Ne7+']);
  s.browse('end');
  flush();
  expect(s.path().actions).toEqual([...s.line.actions]);
  close();
});

describe('study PGN', () => {
  test('nested alternatives rewind one move and preserve the main line', async () => {
    const lines = importPgn(
      '[Event "Study"]\n\n1.e4! {plan} e5 (1...c5 $1 2.Nf3 (2.d4)) 2.Nf3 *'
    );
    const main = { 1: note('plan', 1) };
    const variation = { ...main, 2: note('', 1) };
    expect(lines).toEqual([
      { ...branch('e2e4', 'e7e5', 'g1f3'), notes: main },
      { ...branch('e2e4', 'c7c5', 'g1f3'), notes: variation },
      { ...branch('e2e4', 'c7c5', 'd2d4'), notes: variation },
    ]);
    const { book, close } = await session();
    expect(book.importStudy(lines ?? [])).toBeUndefined();
    flush();
    expect(book.entries()).toEqual(lines ?? []);
    expect(book.importStudy(lines ?? [])).toBeUndefined();
    expect(book.entries()).toHaveLength(3);
    close();
  });
  test('a full book keeps unrelated saved results', async () => {
    const { book, close } = await session();
    for (let i = 1; i <= 48; i++) {
      book.save({
        ...branch('e2e4'),
        position: START.replace(/1$/, String(i)),
        result: 'solved',
      });
      flush();
    }
    const before = book.entries();
    expect(before).toHaveLength(48);
    expect(book.importStudy([branch('d2d4')])).toBe('full');
    flush();
    expect(book.entries()).toEqual(before);
    close();
  });
});
async function retryPgnCopy(
  view: ReturnType<typeof studyView>,
  field: HTMLTextAreaElement
) {
  const exported = field.value;
  view.getByText('Copy PGN').click();
  await view.findByText(/select the text above and copy it manually/);
  field.select();
  expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(
    exported
  );
  view.getByText('Copy PGN').click();
  await view.findByText('PGN copied.');
}

test('analysis offers both exports and protects text already in the PGN field', async () => {
  const kv = chessSavedKv({});
  const { book, close } = await session(kv);
  const lines = [branch('e2e4', 'e7e5'), branch('e2e4', 'c7c5')];
  expect(book.importStudy(lines)).toBeUndefined();
  flush();
  close();
  const writes: string[] = [];
  const view = studyView(kv, (text) => {
    writes.push(text);
    if (writes.length === 1)
      return Promise.reject(new Error('clipboard blocked'));
    return Promise.resolve();
  });
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    const open = await view.findByText('Import or export PGN');
    open.click();
    flush();
    view
      .getByText('Export all saved variations from this starting position')
      .click();
    flush();
    const field = view.getByRole('textbox', { name: 'Study PGN' });
    if (!(field instanceof HTMLTextAreaElement))
      throw new Error('Missing PGN field');
    expect(importPgn(field.value)).toEqual(lines);
    const exported = field.value;
    await retryPgnCopy(view, field);
    expect(writes).toEqual([exported, exported]);
    view.getByText('Import and analyze').click();
    flush();
    view.getByTestId('study-lines').click();
    flush();
    view.getByText('Import or export PGN').click();
    flush();
    view.getByText('Export current line to PGN field').click();
    flush();
    const single = view.getByRole('textbox', { name: 'Study PGN' });
    if (!(single instanceof HTMLTextAreaElement))
      throw new Error('Missing PGN field');
    expect(importPgn(single.value)).toEqual(lines.slice(0, 1));
    view.getByText('Copy PGN').click();
    await view.findByText('PGN copied.');
    expect(writes).toEqual([exported, exported, single.value]);
    expect(
      view
        .getByRole('button', {
          name: 'Export all saved variations from this starting position',
        })
        .hasAttribute('disabled')
    ).toBe(true);
  } finally {
    view.unmount();
  }
});

test('editing a shared move survives forks, navigation, removal and a fresh session', async () => {
  const kv = chessSavedKv({});
  const { s, move, book, close } = await session(kv, false);
  move('d5e7');
  s.annotate(note('Fork!', 3));
  flush();
  move('g8h8');
  s.annotate(note('In the corner'));
  flush();
  s.jump(1);
  flush();
  move('g8f8');
  expect(s.branch()?.notes).toEqual({ 1: note('Fork!', 3) });
  s.annotate(note('Another reply', 5));
  flush();
  s.jump(1);
  flush();
  s.annotate(note('Check and attack the queen', 1));
  flush();
  move('g8h8');
  expect(s.branch()?.notes?.[2]).toEqual(note('In the corner'));
  expect(book.entries()).toHaveLength(2);
  close();
  const again = await session(kv, false);
  again.move('d5e7');
  again.move('g8f8');
  expect(again.s.branch()?.notes).toEqual({
    1: note('Check and attack the queen', 1),
    2: note('Another reply', 5),
  });
  again.s.annotate(EMPTY_NOTE);
  flush();
  expect(again.s.branch()?.notes?.[2]).toBeUndefined();
  const selected = again.s.branch();
  if (!selected) throw new Error('Missing branch');
  again.book.remove(selected);
  flush();
  again.s.jump(1);
  flush();
  expect(again.s.branch()?.notes?.[1]).toEqual(
    note('Check and attack the queen', 1)
  );
  again.close();
});

test('imports add notes to existing prefixes without replacing personal work', async () => {
  const { book, close } = await session();
  const load = (text: string) => book.importStudy(importPgn(text) ?? []);
  expect(load('1.e4 e5 {Open game}')).toBeUndefined();
  flush();
  expect(load('1.e4! {Centre} c5')).toBeUndefined();
  flush();
  expect(load('1.e4')).toBeUndefined();
  flush();
  const before = book.entries();
  expect(before).toEqual([
    { ...branch('e2e4', 'c7c5'), notes: { 1: note('Centre', 1) } },
    {
      ...branch('e2e4', 'e7e5'),
      notes: { 1: note('Centre', 1), 2: note('Open game') },
    },
  ]);
  expect(load('1.e4 {Other} e6 (1...d5)')).toBe('conflict');
  expect(load('1.e4? e6')).toBe('conflict');
  flush();
  expect(book.entries()).toBe(before);
  close();
});

test('move editor persists legal input and exports the selected prefix with its symbols', async () => {
  const kv = chessSavedKv({});
  const { book, close } = await session(kv);
  expect(book.importStudy([branch('e2e4', 'e7e5')])).toBeUndefined();
  flush();
  close();
  const view = studyView(kv);
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    const click = (label: string) => {
      view.getByText(label).click();
      flush();
    };
    const field = () => view.getByRole('textbox', { name: 'Comment on 1. e4' });
    const edit = (value: string) => {
      fireEvent.input(field(), { target: { value } });
      flush();
    };
    click('1. e4');
    edit('Claim the centre');
    click('!?');
    edit('Unsafe } text');
    expect(
      view.getByText('Remove curly braces to save this comment.')
    ).toBeTruthy();
    click('1... e5');
    expect(
      view.getByRole('textbox', { name: 'Comment on 1... e5' })
    ).toHaveValue('');
    click('1. e4!? · Note');
    expect(field()).toHaveValue('Claim the centre');
    edit('Open the diagonal');
    click('Import or export PGN');
    click('Export current line to PGN field');
    const pgn = view.getByRole('textbox', { name: 'Study PGN' });
    expect(pgn).toHaveValue('[Result "*"]\n\n1. e4 $5 {Open the diagonal} *');
    click('Import and analyze');
    view.getByTestId('study-lines').click();
    flush();
    expect(field()).toHaveValue('Open the diagonal');
    click('Clear symbols');
    edit('');
    expect(view.getByText('1. e4')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('an older unannotated study and its practice result survive a PGN import and reopening', async () => {
  const kv = chessSavedKv({});
  const solved = { ...branch('d2d4'), result: 'solved' as const };
  const original = branch('e2e4', 'e7e5');
  await kv.put(asKeyword('chess.study/lines-v1'), {
    [asKeyword('chess.study/entries')]: [original, solved],
  });
  const before = await session(kv);
  expect(before.book.entries()).toEqual([original, solved]);
  const lines = importPgn('1.e4! {Centre} c5 {Defend}');
  expect(before.book.importStudy(lines ?? [])).toBeUndefined();
  flush();
  before.close();
  const after = await session(kv);
  expect(after.book.entries()).toEqual([
    {
      ...branch('e2e4', 'c7c5'),
      notes: { 1: note('Centre', 1), 2: note('Defend') },
    },
    { ...original, notes: { 1: note('Centre', 1) } },
    solved,
  ]);
  after.close();
});

test('different replay clocks on the same moves do not conflict with a saved note or duplicate a line', async () => {
  const { book, close } = await session();
  const first = importPgn('1.e4 {Centre [%clk 0:05:00]} e5 *');
  const next = importPgn('1.e4 {[%clk 0:02:00] [%emt 0:00:01.005]} c5 *');
  expect(book.importStudy(first ?? [])).toBeUndefined();
  expect(book.importStudy(next ?? [])).toBeUndefined();
  expect(book.importStudy(next ?? [])).toBeUndefined();
  flush();
  const notes = { 1: note('Centre') };
  expect(book.entries()).toEqual([
    { ...branch('e2e4', 'c7c5'), notes },
    { ...branch('e2e4', 'e7e5'), notes },
  ]);
  close();
});

test('deselecting an imported symbol keeps the other glyphs and multiline note', async () => {
  const kv = chessSavedKv({});
  const { book, close } = await session(kv);
  expect(
    book.importStudy(
      importPgn('1.e4! $5 $14 {Centre} {Develop [%clk 0:01:00]}') ?? []
    )
  ).toBeUndefined();
  flush();
  close();
  const view = studyView(kv);
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    view.getByText('1. e4! !? $14 · Note').click();
    flush();
    expect(view.getByRole('textbox', { name: 'Comment on 1. e4' })).toHaveValue(
      'Centre\nDevelop'
    );
    view.getByText('!').click();
    flush();
    view.getByText('Import or export PGN').click();
    flush();
    view.getByText('Export current line to PGN field').click();
    flush();
    expect(view.getByRole('textbox', { name: 'Study PGN' })).toHaveValue(
      '[Result "*"]\n\n1. e4 $5 $14 {Centre\nDevelop} *'
    );
  } finally {
    view.unmount();
  }
});

test('the PGN field shares an expanded custom start without cutting off annotations', async () => {
  const view = studyView(chessSavedKv({}));
  const { source } = compactGame();
  const open = async () => {
    (await view.findByTestId('study-lines')).click();
    flush();
    view.getByText('Import or export PGN').click();
    flush();
    return view.getByRole('textbox', { name: 'Study PGN' });
  };
  try {
    fireEvent.input(await open(), { target: { value: source } });
    flush();
    view.getByText('Import and analyze').click();
    flush();
    const field = await open();
    view.getByText('Export current line to PGN field').click();
    flush();
    if (!(field instanceof HTMLTextAreaElement))
      throw new Error('Missing PGN field');
    expect(field.value.length).toBeGreaterThan(16384);
    expect(field.value.length).toBeLessThan(field.maxLength);
    expect(importPgn(field.value)).toEqual(importPgn(source));
  } finally {
    view.unmount();
  }
});

test('editing the field prevents a late clipboard result from confirming the new text', async () => {
  const pending = Promise.withResolvers<undefined>();
  const writes: string[] = [];
  const view = studyView(chessSavedKv({}), (text) => {
    writes.push(text);
    return pending.promise;
  });
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    view.getByText('Import or export PGN').click();
    flush();
    const field = view.getByRole('textbox', { name: 'Study PGN' });
    fireEvent.input(field, { target: { value: '1. e4 *' } });
    flush();
    view.getByText('Copy PGN').click();
    flush();
    view.getByText('Copying PGN…').click();
    expect(writes).toEqual(['1. e4 *']);
    fireEvent.input(field, { target: { value: '1. d4 *' } });
    flush();
    pending.resolve(undefined);
    await pending.promise;
    flush();
    expect(view.queryByText('PGN copied.')).toBeNull();
    view.getByText('Copy PGN').click();
    await view.findByText('PGN copied.');
    expect(writes).toEqual(['1. e4 *', '1. d4 *']);
  } finally {
    view.unmount();
  }
});
