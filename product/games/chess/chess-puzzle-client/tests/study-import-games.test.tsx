import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { LIMIT } from '@product/chess-study-client/study-book';
import { START } from '@product/chess-study-client/study-lines';
import {
  exportStudy,
  exportVariations,
  importPgn,
  MAX_MOVES,
  PGN_LIMIT,
} from '@product/chess-study-client/study-pgn';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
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
    await view.openTools('Import/export');

    click('Import or export PGN');
  };
  const field = () => view.getByRole('textbox', { name: 'Study PGN' });
  await open();
  return {
    view,
    field,
    click,
    open,
    load(text: string, action = 'Import and analyze') {
      fireEvent.input(field(), { target: { value: text } });
      flush();
      click(action);
    },
  };
}

const longGame = `
1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Na5
10. Bc2 c5 11. d4 Qc7 12. Nbd2 Nc6 13. d5 Nd8 14. Nf1 Ne8 15. g4 g6 16. Ng3 Ng7 17. Kh2 f6
18. Rg1 Nf7 19. Be3 Bd7 20. Qd2 Rfb8 21. Nxe5 fxe5 22. b3 Qc8 23. Bxc5 Qxc5 24. Qh6 Rb6
25. h4 Qxc3 26. Qxg6 Qxa1 27. Bd1 Qxd1 28. Qxh7+ Kxh7 29. Nf5 Qxg1+ 30. Kxg1 Bxh4
31. Nxh4 Bf5 32. g5 Nxg5 33. Nxf5 Nxf5 34. exf5 Kg8 35. f6 b4 36. a4 bxa3 {En passant}
37. Kh2 Rxb3 38. f7+ Kxf7 39. Kh1 Rh3+ 40. Kg1 Re8 41. f4 exf4 42. Kf2 f3 43. Kf1 f2
44. Kxf2 Rd3 45. Kg2 Rd2+ 46. Kg3 Ra2 47. Kf4 Ra1 48. Kxg5 Rh1 49. Kg4 Re6 50. Kg3 a2
51. Kf4 Kg7 52. Kg5 Re5+! {Check} 53. Kg4 {Step back} (53. Kf4 a1=Q! {Queen}) 53... Re7
54. Kf5 a1=B?! $14 {Underpromotion} *`;

test('a long game reopens with late variations and annotations after a failed import', async () => {
  const kv = chessSavedKv({});
  const { view, load, field, open, click } = await importer(kv);
  try {
    load(longGame);
    await open();
    view.tab('Analysis');
    expect(view.getByText('54... a1=B?! $14 · Note')).toBeVisible();
    view.tab('Import/export');
    const overflow = 'Nf3 Nf6 Ng1 Ng8 '.repeat(MAX_MOVES / 4) + 'Nf3 *';
    load(overflow);
    expect(field()).toHaveValue(overflow);
    expect(view.getByText(/Nothing was saved/)).toBeVisible();
    view.tab('Analysis');
    expect(view.getByText('54... a1=B?! $14 · Note')).toBeVisible();
    click('52... Re5+! · Note');
    click('Kf4');
    click('53... a1=Q! · Note');
    expect(
      view.getByRole('textbox', { name: 'Comment on 53... a1=Q' })
    ).toHaveValue('Queen');
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    const lines = restored.book.entries();
    expect(lines.map((line) => line.actions.length)).toEqual([108, 106]);
    expect(lines.map((line) => line.notes?.[72])).toEqual([
      note('En passant'),
      note('En passant'),
    ]);
    expect(lines[0]?.notes?.[108]).toEqual(note('Underpromotion', 6, 14));
    expect(lines[1]?.notes?.[106]).toEqual(note('Queen', 1));
    expect(importPgn(exportVariations(lines, branch()) ?? '')).toEqual([
      ...lines,
    ]);
  } finally {
    restored.close();
  }
});

test('shared long-line notes are stored once and survive branch removal but not note deletion', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  expect(seed.book.importStudy(importPgn(longGame) ?? [])).toBeUndefined();
  flush();
  seed.close();
  const raw = await kv.get(asKeyword('chess.study/lines-v1'));
  expect(JSON.stringify(raw).match(/En passant/g)).toHaveLength(1);

  const edit = await session(kv);
  const variation = edit.book.entries()[1];
  if (!variation) throw new Error('Missing late variation');
  expect(variation.notes?.[104]).toEqual(note('Check', 1));
  edit.book.annotate(
    { ...variation, actions: variation.actions.slice(0, 104) },
    note('')
  );
  flush();
  edit.close();

  const remove = await session(kv);
  const [main, other] = remove.book.entries();
  if (!main || !other) throw new Error('Missing study branches');
  expect(main.notes?.[104]).toBeUndefined();
  expect(other.notes?.[104]).toBeUndefined();
  remove.book.remove(main);
  flush();
  remove.close();

  const restored = await session(kv);
  expect(restored.book.entries()).toEqual([other]);
  expect(restored.book.entries()[0]?.notes).toEqual({
    72: note('En passant'),
    106: note('Queen', 1),
  });
  restored.close();
});

test('copying an entire study restores every variation on another device without private labels or drills', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  const lines = importPgn(
    '1.e4! {Centre} e5 (1...c5 $14 {Reply}) *\n' + custom
  );
  if (!lines) throw new Error('Missing study');
  expect(seed.book.importStudy(lines)).toBeUndefined();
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
  expect(seed.book.importStudy(lines)).toBeUndefined();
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
  seed.book.importStudy(importPgn('1.e4 {Centre} *') ?? []);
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
    view.tab('Analysis');
    expect(view.getByText('Jump to a move in Private plan')).toBeTruthy();
    view.tab('Import/export');
    click('Export all saved variations from this starting position');
    expect(field()).toHaveValue(
      '[Result "*"]\n\n1. e4 {Centre} 1... e5 (1... c5) *'
    );
    view.closeTools();
    view.getByTestId('study-lines').click();
    flush();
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

test('preview skips a conflicting chapter and imports selected games with all variations in paste order', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.importStudy(importPgn('1.e4 {My note} *') ?? []);
  flush();
  seed.book.save({ ...branch('a2a3'), result: 'solved' });
  flush();
  const original = seed.book.entries();
  seed.close();
  const selected =
    '[Event "Chapter \\"B\\""]\n1.d4 {Centre} d5 (1...Nf6! {Reply}) *\n' +
    custom;
  const text = '1.e4 {Other} *\n' + selected;
  const { view, load, field, click, open } = await importer(kv);
  try {
    load(text, 'Preview games');
    click('Import selected games');
    expect(view.getByText(/conflicting comments/)).toBeVisible();
    expect(field()).toHaveValue(text);
    click('Clear selection');
    expect(
      view.getByRole('button', { name: 'Import selected games' })
    ).toBeDisabled();
    click('Game 3 · Nf6');
    click('Game 2 · Chapter "B" · d4 d5');
    expect(
      view.getByRole('button', { name: 'Game 1 · e4', pressed: false })
    ).toBeVisible();
    expect(view.getByText('Selected games · 2 of 3')).toBeVisible();
    click('Hide PGN');
    click('Import or export PGN');
    click('Import selected games');
    await open();
    view.tab('Analysis');
    expect(view.getByText('1... d5')).toBeVisible();
    view.tab('Import/export');
    click('Export entire study');
    expect(field()).toHaveValue(
      exportStudy([...(importPgn(selected) ?? []), ...original])
    );
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual([
    ...(importPgn(selected) ?? []),
    ...original,
  ]);
  restored.close();
});

test('editing the paste invalidates the preview and a malformed final game blocks selection', async () => {
  const kv = chessSavedKv({});
  const { view, load, click, field } = await importer(kv);
  try {
    load('1.e4 *\n1.d4 *', 'Preview games');
    click('Game 1 · e4');
    const broken = '1.c4 *\n1.e4 e4 *';
    load(broken, 'Preview games');
    expect(view.getByText(/Nothing was saved/)).toBeVisible();
    expect(field()).toHaveValue(broken);
    expect(view.queryByText('Game 2 · d4')).toBeNull();
    expect(view.queryByText('Import selected games')).toBeNull();
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual([]);
  restored.close();
});

test('named study transfer preserves notes and local practice progress without sharing it', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  const lines = importPgn(
    '1.e4! {Centre} e5 (1...c5 $14 {Reply}) *\n' + custom
  );
  if (!lines?.[1]) throw new Error('Missing variation');
  const named = lines.map((line, i) => ({ ...line, lineName: 'Plan ' + i }));
  expect(seed.book.importStudy(named)).toBeUndefined();
  seed.book.train(lines[1], 'black', 'mastered');
  seed.book.save({ ...branch('d2d4'), result: 'solved' });
  flush();
  const before = seed.book.entries();
  seed.close();
  let pasted = '';
  const from = await importer(kv, async (text) => {
    pasted = text;
  });
  try {
    from.click('Export entire study with line names');
    from.click('Copy PGN');
    await from.view.findByText('PGN copied.');
    expect(importPgn(pasted)).toEqual(named);
    expect(pasted).not.toMatch(/mastered|solved|schedule|training/);
    expect(
      from.view.getByRole('button', {
        name: 'Export entire study with line names',
      })
    ).toBeDisabled();
    from.click('Import and analyze');
  } finally {
    from.view.unmount();
  }
  const source = await session(kv);
  expect(source.book.entries()).toEqual(before);
  source.close();

  const fresh = chessSavedKv({});
  const to = await importer(fresh);
  try {
    to.load(pasted, 'Preview games');
    to.click('Import selected games');
    await to.open();
    to.view.tab('Analysis');
    expect(to.view.getByText('Jump to a move in Plan 0')).toBeVisible();
    to.view.tab('Import/export');
    to.click('Export entire study with line names');
    expect(to.field()).toHaveValue(pasted);
  } finally {
    to.view.unmount();
  }
  const restored = await session(fresh);
  expect(restored.book.entries()).toEqual(named);
  restored.close();
});

test('a name conflict leaves every game and the paste intact, even for a single starting position', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  const original = { ...branch('e2e4'), lineName: 'Local' };
  expect(seed.book.importStudy([original])).toBeUndefined();
  flush();
  seed.close();
  const { click, view, field, load } = await importer(kv);
  try {
    click('Export entire study with line names');
    expect(field()).toHaveValue(
      '[StudyLine1 "Local"]\n[Result "*"]\n\n1. e4 *'
    );
    const paste = custom + '\n[StudyLine1 "Other"]\n1.e4 {New note} *';
    load(paste);
    expect(view.getByText(/A line name conflicts/)).toBeVisible();
    expect(field()).toHaveValue(paste);
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual([original]);
  restored.close();
});
