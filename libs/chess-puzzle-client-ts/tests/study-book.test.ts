import { describe, expect, test } from 'bun:test';
import {
  continuations,
  type Entry,
  isBook,
  MAX_PLIES,
  remember,
} from '@libs/chess-study-client-ts/study-book';
import {
  play,
  START,
  tactics,
  trace,
} from '@libs/chess-study-client-ts/study-lines';
import { branch, notation } from './study-fixture';

describe('study paths', () => {
  test('all exercises have legal solutions and recorded replies', () => {
    expect(
      tactics().map((line) => trace(line.position, line.actions).map(notation))
    ).toEqual([
      ['Ne7+', 'Kh8', 'Nxc8'],
      ['Re8#'],
      ['Qh4#'],
      ['Qxe8#'],
      ['b8=N+', 'Ke8', 'Nxc6'],
      ['Qg8+', 'Rxg8', 'Nf7#'],
    ]);
  });
  test('illegal and stale lines cannot replay a partial solution', () => {
    expect(play(START, 'e2e5')).toBeNull();
    expect(trace(START, ['e2e4', 'e2e3'])).toEqual([]);
    expect(isBook([branch('g1f3')])).toBe(true);
    for (const item of [
      branch(),
      branch('invalid'),
      branch(...Array<string>(MAX_PLIES + 1).fill('a1a2')),
      { ...branch('a1a2'), position: 'bad' },
      { ...branch('a1a2'), result: 42 },
    ])
      expect(isBook([item])).toBe(false);
    expect(isBook(Array<Entry>(49).fill(branch('e2e4')))).toBe(false);
  });
  test('diverging replies remain reachable while extensions replace prefixes', () => {
    const first = branch('e2e4');
    const fen = play(START, 'e2e4')?.fen ?? '';
    const book = [
      first,
      branch('e2e4', 'c7c5'),
      branch('e2e4', 'e7e5'),
      branch('d2d4'),
    ].reduce<readonly Entry[]>(remember, []);
    expect(book).toHaveLength(3);
    expect(continuations(book, first, fen).map((m) => m.san)).toEqual([
      'e5',
      'c5',
    ]);
    expect(continuations(book, branch(), START).map((m) => m.san)).toEqual([
      'd4',
      'e4',
    ]);
    const updated = remember(remember(book, { ...first, result: 'retry' }), {
      ...first,
      result: 'solved',
    });
    expect(updated).toHaveLength(4);
    expect(updated[0]?.result).toBe('solved');
  });
});

test('revisiting a branch or its prefix does not consume a saved slot', () => {
  const line = branch('e2e4', 'c7c5', 'g1f3');
  const book = [line, branch('d2d4')];
  expect(remember(book, branch('e2e4'))).toBe(book);
  expect(remember(book, branch('e2e4', 'c7c5'))).toBe(book);
  expect(remember(book, line)).toBe(book);
  expect(remember(book, branch('e2e4', 'e7e5'))).toHaveLength(3);
});

test.each([257, 512])(
  'a %i-ply saved line can share a book with a short line',
  (plies) => {
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const long = branch(
      ...Array.from({ length: plies }, (_, i) => cycle[i % 4] ?? '')
    );
    expect(isBook([long, branch('d2d4')])).toBe(true);
  }
);
