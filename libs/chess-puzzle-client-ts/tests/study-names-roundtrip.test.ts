import { expect, test } from 'bun:test';
import { type Entry, LIMIT } from '@libs/chess-study-client-ts/study-book';
import { START } from '@libs/chess-study-client-ts/study-lines';
import { exportStudy, importPgn } from '@libs/chess-study-client-ts/study-pgn';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { session } from './study-view';

function transfer(lines: readonly Entry[]) {
  const pgn = exportStudy(lines, 'include');
  if (!pgn) throw new Error('Expected an exportable study');
  const restored = importPgn(pgn);
  if (!restored) throw new Error('Expected an importable study');
  return restored;
}

test('nested replies retain the right name and notes across games and storage', async () => {
  const opening = ['e2e4', 'e7e5', 'g1f3'];
  const shared = { 1: note('Centre', 1), 3: note('Attack e5', 14) };
  const italian = [...opening, 'b8c6', 'f1c4'];
  const position =
    'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 17';
  const lines = [
    {
      ...branch(...italian, 'g8f6'),
      lineName: 'Two knights',
      notes: { ...shared, 6: note('Develop', 1) },
    },
    {
      ...branch('g8f6', 'c2c4'),
      position,
      lineName: 'Indian',
      notes: { 2: note('Occupy the centre', 255) },
    },
    {
      ...branch(...italian, 'f8c5'),
      lineName: 'Piano',
      notes: { ...shared, 6: note('Mirror', 5) },
    },
    { ...branch(...opening, 'g8f6'), notes: shared },
    { ...branch(...opening, 'b8c6', 'f1b5'), lineName: 'López', notes: shared },
    {
      ...branch('g8f6', 'g1f3'),
      position,
      lineName: 'Two knights',
      notes: { 2: note('Flexible', 6) },
    },
  ];
  const kv = chessSavedKv({});
  const saved = await session(kv);
  try {
    expect(saved.book.importStudy(transfer(lines))).toBeUndefined();
    flush();
  } finally {
    saved.close();
  }
  const reopened = await session(kv);
  try {
    const restored = transfer(reopened.book.entries());
    expect(restored).toHaveLength(lines.length);
    for (const line of lines) expect(restored).toContainEqual(line);
  } finally {
    reopened.close();
  }
});

test('conflicting names on two imported games or a shortened line reject the whole paste', async () => {
  const { book, close } = await session();
  try {
    const main = branch('e2e4', 'e7e5');
    book.save(main);
    book.train(main, 'black', 'mastered');
    flush();
    const before = book.entries();
    for (const suffix of [
      '[GamezillaLine1 "Short"]\n1.e4 *',
      '[GamezillaLine1 "First"]\n1.e4 e5 *\n[GamezillaLine1 "Second"]\n1.e4 e5 *',
    ]) {
      const entries = importPgn('1.d4 {New game} *\n' + suffix);
      if (!entries) throw new Error('Expected valid PGN before merging');
      expect(book.importStudy(entries)).toBe('name');
      flush();
      expect(book.entries()).toBe(before);
    }
  } finally {
    close();
  }
});

test('a full library accepts an exact name and note update but never trades a saved line for a new one', async () => {
  const { book, close } = await session();
  try {
    const lines = Array.from({ length: LIMIT }, (_, i) => ({
      ...branch('e2e4'),
      position: START.replace(/1$/, String(i + 1)),
    }));
    expect(book.importStudy(lines)).toBeUndefined();
    const main = branch('e2e4');
    book.train(main, 'white', 'mastered');
    flush();
    const trained = book.entries()[0];
    const named = {
      ...main,
      lineName: 'Main',
      notes: { 1: note('Centre', 1) },
    };
    expect(book.importStudy(transfer([named]))).toBeUndefined();
    flush();
    const full = book.entries();
    expect(full[0]).toEqual({ ...trained, ...named });
    expect(full).toHaveLength(LIMIT);
    expect(
      book.importStudy(transfer([{ ...branch('d2d4'), lineName: 'Other' }]))
    ).toBe('full');
    flush();
    expect(book.entries()).toBe(full);
  } finally {
    close();
  }
});
