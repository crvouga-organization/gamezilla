import { expect, test } from 'bun:test';
import {
  isBook,
  LINE_NAME_LIMIT,
} from '@libs/chess-study-client-ts/study-book';
import { START } from '@libs/chess-study-client-ts/study-lines';
import {
  branchNotes,
  COMMENT_LIMIT,
  MARK_LIMIT,
  validMark,
} from '@libs/chess-study-client-ts/study-notes';
import {
  exportStudy,
  importPgn,
  MAX_MOVES,
  PGN_LIMIT,
} from '@libs/chess-study-client-ts/study-pgn';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { session } from './study-view';

const mixed = Array.from('abcdefgh').flatMap((file) => [
  'G' + file + '2' + file + '4',
  'R' + file + '4',
]);

test('board gestures add or clear a mark without losing the comment and glyphs', () => {
  const original = note('Attack the centre', 1, 14);
  const marked = { ...original, marks: ['Ge4'] };
  expect(branchNotes.toggleMark(original, 'Ge4')).toEqual(marked);
  const cleared = branchNotes.toggleMark(marked, 'Ge4');
  expect(cleared).toEqual({ ...original, marks: [] });
  if (!cleared) throw new Error('Missing cleared note');
  expect(branchNotes.editPly({ 1: marked }, 1, cleared)).toEqual({
    1: original,
  });
  expect(branchNotes.toggleMark(marked, 'Ge4e4')).toBeNull();
  expect(branchNotes.toggleMark(marked, 'Xe4')).toBeNull();
  expect(marked.marks).toEqual(['Ge4']);
});

test('a gesture recolors the matching shape in place, keeping reversed arrows and squares distinct', () => {
  const original = {
    ...note('Counterattack', 3),
    marks: ['Ge4', 'Re4d5', 'Yd5e4'],
  };
  expect(branchNotes.toggleMark(original, 'Be4d5')).toEqual({
    ...original,
    marks: ['Ge4', 'Be4d5', 'Yd5e4'],
  });
  expect(branchNotes.toggleMark(original, 'Ye4')).toEqual({
    ...original,
    marks: ['Ye4', 'Re4d5', 'Yd5e4'],
  });
  expect(original.marks).toEqual(['Ge4', 'Re4d5', 'Yd5e4']);
});

test('a full board still allows removal and recoloring but refuses new shapes', () => {
  const full = { ...note('Centre', 1), marks: mixed };
  expect(branchNotes.toggleMark(full, 'Yh1')).toBeNull();
  expect(branchNotes.toggleMark(full, 'Ba2a4')).toEqual({
    ...full,
    marks: ['Ba2a4', ...mixed.slice(1)],
  });
  expect(branchNotes.toggleMark(full, 'Ga2a4')).toEqual({
    ...full,
    marks: mixed.slice(1),
  });
  expect(full.marks).toHaveLength(MARK_LIMIT);
});

test('stored marks use one color per square or directed arrow and only belong to saved moves', () => {
  const valid = (marks: unknown, ply = 1) =>
    isBook([{ ...branch('e2e4'), notes: { [ply]: { ...note(''), marks } } }]);
  for (const value of ['Ge4', 'Rd2d4', 'Yd4', 'Ba1h8'])
    expect(validMark(value)).toBe(true);
  for (const value of [
    null,
    1,
    'Xe4',
    'Ga1a1',
    'Ye0',
    'Rh9',
    'Gi4',
    'B1234',
    'Ra1a2q',
  ]) {
    expect(validMark(value)).toBe(false);
    expect(valid([value])).toBe(false);
  }
  expect(valid(['Ge4', 'Ye4d5', 'Gd5e4'])).toBe(true);
  expect(valid(mixed)).toBe(true);
  expect(valid(mixed, 0)).toBe(false);
  for (const marks of [
    null,
    'Ge4',
    Array<string>(1),
    ['Ge4', 'Ye4'],
    ['Ge4', 'Ge4'],
    ['Ge4d5', 'Ye4d5'],
    [...mixed, 'Ra1'],
  ])
    expect(valid(marks)).toBe(false);
});

test('PGN shares mixed annotations at common moves and keeps branches separate', () => {
  const lines = importPgn(
    [
      '1. e4! {Centre [%cal Ge2e4,Rb1c3] now [%clk 0:03:00] [%eval 0.11]}',
      '{[%csl Yd4]} 1... e5 {[%cal Bf8c5]} (1... c5 ; [%csl Rc5] Sicilian',
      ') *',
    ].join('\n')
  );
  const first = {
    ...note('Centre now [%eval 0.11]', 1),
    marks: ['Ge2e4', 'Rb1c3', 'Yd4'],
  };
  expect(lines).toEqual([
    {
      ...branch('e2e4', 'e7e5'),
      notes: { 1: first, 2: { ...note(''), marks: ['Bf8c5'] } },
    },
    {
      ...branch('e2e4', 'c7c5'),
      notes: { 1: first, 2: { ...note('Sicilian'), marks: ['Rc5'] } },
    },
  ]);
  const output = exportStudy(lines ?? []);
  expect(output).toContain(
    'e4 $1 {Centre now [%eval 0.11] [%cal Ge2e4,Rb1c3] [%csl Yd4]} 1... e5'
  );
  expect(importPgn(output ?? '')).toEqual(lines);
});

test('root comments and unsupported metadata stay literal, excessive and conflicting marks fail atomically', () => {
  const lines = importPgn(
    '{Start [%csl Ya2]} 1.e4 {Keep [%cal Ph5h6] [%csl Ye4e5] [%other ok]} {[%cal Ge2e4]} *'
  );
  expect(lines).toEqual([
    {
      ...branch('e2e4'),
      notes: {
        1: {
          ...note(
            'Start [%csl Ya2]\nKeep [%cal Ph5h6] [%csl Ye4e5] [%other ok]'
          ),
          marks: ['Ge2e4'],
        },
      },
    },
  ]);
  expect(importPgn(exportStudy(lines ?? []) ?? '')).toEqual(lines);
  const tags = mixed
    .map((mark) =>
      mark.length === 3 ? '[%csl ' + mark + ']' : '[%cal ' + mark + ']'
    )
    .join(' ');
  expect(importPgn('1.d4 *\n1.e4 {' + tags + '} {[%csl Ya1]} *')).toBeNull();
  expect(importPgn('1.e4 {[%csl Ge4]} {[%csl Re4]} *')).toBeNull();
});

test('edits retain shared markings through reload until explicitly cleared', async () => {
  const kv = chessSavedKv({});
  const path = branch('e2e4');
  const initial = await session(kv);
  try {
    initial.book.save(branch('e2e4', 'c7c5'));
    initial.book.save(branch('e2e4', 'e7e5'));
    initial.book.annotate(path, { ...note(''), marks: ['Ge4', 'Ye4d5'] });
    initial.book.annotate(path, note('Centre', 1));
    flush();
  } finally {
    initial.close();
  }
  const { book, close } = await session(kv);
  try {
    expect(book.entries()).toHaveLength(2);
    for (const line of book.entries())
      expect(line.notes?.[1]).toEqual({
        ...note('Centre', 1),
        marks: ['Ge4', 'Ye4d5'],
      });
    book.annotate(path, note(''));
    flush();
    for (const line of book.entries())
      expect(line.notes?.[1]).toEqual({ ...note(''), marks: ['Ge4', 'Ye4d5'] });
    book.annotate(path, { ...note('Reply', 2), marks: [] });
    flush();
    for (const line of book.entries())
      expect(line.notes?.[1]).toEqual(note('Reply', 2));
    book.annotate(path, { ...note(''), marks: [] });
    flush();
    for (const line of book.entries()) expect(line.notes).toBeUndefined();
  } finally {
    close();
  }
});

test('merging notes keeps the schedule and rejects a conflicting collection without writing its other lines', async () => {
  const { book, close } = await session();
  try {
    const path = branch('e2e4', 'e7e5');
    book.save(path);
    book.train(path, 'white', 'mastered');
    book.annotate(branch('e2e4'), note('Centre', 1));
    expect(
      book.importStudy(importPgn('1.e4 {[%csl Ge4,Yd4]} e5 *') ?? [])
    ).toBeUndefined();
    flush();
    const original = book.entries();
    expect(original[0]?.notes?.[1]).toEqual({
      ...note('Centre', 1),
      marks: ['Ge4', 'Yd4'],
    });
    expect(original[0]?.schedule?.white?.days).toBe(1);
    expect(
      book.importStudy(importPgn('1.e4 {[%csl Yd4,Ge4]} e5 *') ?? [])
    ).toBeUndefined();
    expect(
      book.importStudy(importPgn('1.d4 *\n1.e4 {[%csl Ye4]} c5 *') ?? [])
    ).toBe('conflict');
    flush();
    expect(book.entries()).toBe(original);
  } finally {
    close();
  }
});

test('every move can carry full text, glyphs and alternating marks with an escaped name and long move numbers', () => {
  expect(mixed).toHaveLength(MARK_LIMIT);
  const full = {
    ...note('x'.repeat(COMMENT_LIMIT), 250, 251, 252, 253, 254, 255),
    marks: mixed,
  };
  const actions = Array<string[]>(MAX_MOVES / 4)
    .fill(['g1f3', 'g8f6', 'f3g1', 'f6g8'])
    .flat();
  const line = {
    ...branch(...actions),
    position: START.replace(/1$/, '5000000000000000'),
    lineName: '"'.repeat(LINE_NAME_LIMIT),
    notes: Object.fromEntries(actions.map((_, i) => [i + 1, full])),
  };
  const output = exportStudy([line], 'include');
  expect(output?.length).toBeLessThanOrEqual(PGN_LIMIT);
  expect(importPgn(output ?? '')).toEqual([line]);
});

test('literal markings before a black move survive export on main and alternate lines', () => {
  const pgn =
    '1.e4 1... {Before [%csl Ya2]} e5 {[%csl Ga2]} (1... {Opt [%csl Ge4]} c5) *';
  const lines = importPgn(pgn);
  expect(lines?.[0]?.notes?.[2]?.marks).toEqual(['Ga2']);
  expect(lines?.[1]?.notes?.[2]?.marks).toBeUndefined();
  const exported = exportStudy(lines ?? []);
  expect(exported).toContain('1... {Before [%csl Ya2]} e5 {[%csl Ga2]}');
  expect(importPgn(exported ?? '')).toEqual(lines);
});
