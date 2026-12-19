import { expect, test } from 'bun:test';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { LIMIT } from '../src/study-book';
import { START } from '../src/study-lines';
import { exportVariations, importPgn, PGN_LIMIT } from '../src/study-pgn';
import { branch, note } from './study-fixture';
import { session, studyView } from './study-view';

const black = START.replace(' w ', ' b ').replace(/1$/, '24');
const custom = '[SetUp "1"]\n[FEN "' + black + '"]\n\n24... Nf6!? {Plan} *';

test('a pasted collection round trips by starting position, ignoring headers and markers inside comments', () => {
  const text = [
    '[Event "Private 0-1"]',
    '[Result "1-0"]',
    '1.e4 {Look at 0-1\n\n[Event "Game"] *} e5 (1...c5) 1-0 ; *',
    '',
    custom,
    '1.d4 d5 1/2-1/2',
  ].join('\n');
  const lines = importPgn(text);
  const shared = { 1: note('Look at 0-1\n\n[Event "Game"] *') };
  const expected = [
    { ...branch('e2e4', 'e7e5'), notes: shared },
    { ...branch('e2e4', 'c7c5'), notes: shared },
    { ...branch('g8f6'), position: black, notes: { 1: note('Plan', 5) } },
    branch('d2d4', 'd7d5'),
  ];
  expect(lines).toEqual(expected);
  const games = [START, black].map((position) =>
    exportVariations(lines ?? [], { position, actions: [] })
  );
  const output = games.join('\r\n\r\n');
  expect(output).not.toContain('Private');
  const restored = importPgn(output);
  expect(restored).toHaveLength(expected.length);
  for (const entry of expected) expect(restored).toContainEqual(entry);
});

test('each game needs a complete result, valid headers and a legal move tree', () => {
  for (const text of [
    '1.e4 * 1.d4 *',
    '1.e4 *\n1.d4',
    '1.e4 *\n1.d4 0-1\n[Event "Empty"]',
    '1.e4 *\n1.d4 d4 *',
    '1.e4 *\n[Result "0-1"] 1.d4 1-0',
    '1.e4 *\n[Variant "Chess960"] 1.d4 *',
    '1.e4 (1.d4 *\n1.c4) *',
    '1.e4 *\n{incomplete',
  ])
    expect(importPgn(text)).toBeNull();
  expect(importPgn('1.e4')).toEqual([branch('e2e4')]);
});

test('all games share the character, half-move and variation budgets', () => {
  const short = '1.e4 *\n';
  expect(importPgn(short.repeat(LIMIT))).toHaveLength(LIMIT);
  expect(importPgn(short.repeat(LIMIT) + '1.d4 *')).toBeNull();
  expect(importPgn(short.repeat(LIMIT - 1) + '1.d4 (1.c4) *')).toBeNull();
  const maxMoves = ('Nf3 Nf6 Ng1 Ng8 '.repeat(16) + '*\n').repeat(4);
  expect(importPgn(maxMoves)).toHaveLength(4);
  expect(importPgn(maxMoves + short)).toBeNull();
  expect(importPgn(short + ' '.repeat(PGN_LIMIT) + short)).toBeNull();
});

async function importer(
  kv: ReturnType<typeof chessSavedKv>,
  copy?: (text: string) => Promise<void>
) {
  const view = studyView(kv, copy, { width: 320, height: 568 });
  const click = (name: string) => {
    view.getByRole('button', { name }).click();
    flush();
  };
  const open = async () => {
    (await view.findByTestId('study-lines')).click();
    flush();
    click('Import or export PGN');
  };
  const field = () => view.getByRole('textbox', { name: 'Study PGN' });
  await open();
  return {
    view,
    field,
    click,
    open,
    load(text: string) {
      fireEvent.input(field(), { target: { value: text } });
      flush();
      click('Import and analyze');
    },
  };
}

test('copying an entire study restores every variation on another device without private labels or drills', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  const lines = importPgn(
    '1.e4! {Centre} e5 (1...c5 $14 {Reply}) *\n' + custom
  );
  if (!lines) throw new Error('Missing study');
  expect(seed.book.importLines(lines)).toBe(true);
  flush();
  const first = seed.book.entries()[0];
  if (!first) throw new Error('Missing saved variation');
  seed.book.rename(first, 'Private plan');
  seed.book.save({ ...branch('d2d4'), result: 'solved' });
  flush();
  seed.close();

  let pasted = '';
  const from = await importer(kv, async (text) => {
    pasted = text;
  });
  try {
    from.click('Export entire study');
    from.click('Copy PGN');
    await from.view.findByText('PGN copied.');
    expect(from.field()).toHaveValue(pasted);
    expect(pasted).not.toContain('Private plan');
    expect(importPgn(pasted)).toEqual(lines);
    expect(
      from.view.getByRole('button', { name: 'Export entire study' })
    ).toBeDisabled();
  } finally {
    from.view.unmount();
  }

  const fresh = chessSavedKv({});
  const to = await importer(fresh);
  try {
    expect(to.view.queryByText('Export entire study')).toBeNull();
    to.load(pasted);
    await to.open();
    to.click('Export entire study');
    expect(to.field()).toHaveValue(pasted);
  } finally {
    to.view.unmount();
  }
  const restored = await session(fresh);
  expect(restored.book.entries()).toEqual(lines);
  restored.close();
});

test('one illegal move in a different starting position blocks copying partial PGN', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  const lines = [branch('e2e4'), { ...branch('g8g6'), position: black }];
  expect(seed.book.importLines(lines)).toBe(true);
  flush();
  seed.close();
  const { click, view, field } = await importer(kv);
  try {
    click('Export entire study');
    expect(view.getByText(/contain an invalid move/)).toBeVisible();
    expect(field()).toHaveValue('');
    expect(view.queryByText('Copy PGN')).toBeNull();
    click('Export all saved variations from this starting position');
    expect(field()).toHaveValue('[Result "*"]\n\n1. e4 *');
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual(lines);
  restored.close();
});

test('a collection opens its first game and extends a named line without exporting local metadata', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.importLines(importPgn('1.e4 {Centre} *') ?? []);
  flush();
  const first = seed.book.entries()[0];
  if (!first) throw new Error('Missing original line');
  seed.book.rename(first, 'Private plan');
  flush();
  seed.close();
  const { view, field, click, open, load } = await importer(kv);
  try {
    load('[Event "Private event"]\n1.e4 e5 *\n\n' + custom + '\n1.e4 c5 *');
    await open();
    expect(view.getByText('Jump to a move in Private plan')).toBeTruthy();
    click('Export all saved variations from this starting position');
    expect(field()).toHaveValue(
      '[Result "*"]\n\n1. e4 {Centre} 1... e5 (1... c5) *'
    );
    click('Saved lines (3)');
    click('Resume Nf6');
    await open();
    click('Export current line to PGN field');
    expect(field()).toHaveValue(
      '[SetUp "1"]\n[FEN "' +
        black +
        '"]\n[Result "*"]\n\n24... Nf6 $5 {Plan} *'
    );
  } finally {
    view.unmount();
  }
  const after = await session(kv);
  expect(after.book.entries()).toEqual([
    {
      ...branch('e2e4', 'e7e5'),
      lineName: 'Private plan',
      notes: { 1: note('Centre') },
    },
    { ...branch('g8f6'), position: black, notes: { 1: note('Plan', 5) } },
    { ...branch('e2e4', 'c7c5'), notes: { 1: note('Centre') } },
  ]);
  after.close();
});

test('bad, conflicting or over-capacity collections preserve the paste and all previous work', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  for (let i = 1; i < LIMIT; i++) {
    seed.book.save({
      ...branch('c2c4'),
      position: START.replace(/1$/, String(i)),
      result: 'solved',
    });
    flush();
  }
  const before = seed.book.entries();
  seed.close();
  const { view, field, load } = await importer(kv);
  try {
    for (const text of [
      '1.e4 *\n1.d4 d4 *',
      '1.e4 {Centre} *\n1.e4 {Other} e5 *',
      '1.e4 *\n1.d4 *',
    ]) {
      load(text);
      expect(field()).toHaveValue(text);
      expect(view.getByText(/Nothing was saved/)).toBeVisible();
    }
  } finally {
    view.unmount();
  }
  const after = await session(kv);
  expect(after.book.entries()).toEqual(before);
  after.close();
});
