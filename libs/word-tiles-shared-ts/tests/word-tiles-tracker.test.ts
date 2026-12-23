import { describe, expect, test } from 'bun:test';
import { parseCell } from '../src/word-tiles-board';
import { DEFAULT_LEXICON_KEY } from '../src/word-tiles-lexicon';
import { EMPTY_BOARD, newPosition } from '../src/word-tiles-position';
import { BLANK, TILE_COUNT, TILES } from '../src/word-tiles-tiles';
import { extractBoardWords, unseenTiles } from '../src/word-tiles-tracker';

function boardWith(
  entries: readonly {
    readonly from: string;
    readonly letters: string;
    readonly down?: boolean;
  }[]
): string {
  const cells = EMPTY_BOARD.split('');
  for (const entry of entries) {
    const start = parseCell(entry.from);
    if (start === null) throw new Error(`bad cell ${entry.from}`);
    const step = entry.down ? 15 : 1;
    for (const [index, ch] of Array.from(entry.letters).entries()) {
      cells[start + index * step] = ch;
    }
  }
  return cells.join('');
}

function tileIds(letters: string): string {
  const taken = new Set<number>();
  return Array.from(letters)
    .map((symbol) => {
      const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
      if (!tile) throw new Error(`no ${symbol}`);
      taken.add(tile.id);
      return tile.id;
    })
    .join(',');
}

describe('unseenTiles', () => {
  test('counts all 100 tiles on an empty board for a watcher with no hand', () => {
    const position = newPosition(2, DEFAULT_LEXICON_KEY);
    const summary = unseenTiles(position, null);
    expect(summary.unseenTotal).toBe(TILE_COUNT);
    expect(summary.bagCount).toBe(86);
    expect(summary.opponentRackCount).toBe(14);
    expect(summary.vowels).toBe(9 + 12 + 9 + 8 + 4);
    expect(summary.blanks).toBe(2);
    expect(summary.consonants).toBe(100 - 42 - 2);
  });

  test('subtracts committed board tiles, blanks (lowercase), and viewer rack without leaking opponent rack', () => {
    const board = boardWith([
      { from: 'g8', letters: 'CaT' },
      { from: 'i8', letters: 'TOE', down: true },
    ]);
    const position = {
      ...newPosition(2, DEFAULT_LEXICON_KEY),
      board,
      bag: 81,
    };
    const hand = tileIds('QZ?AEIO');
    const summary = unseenTiles(position, hand);

    expect(summary.unseenTotal).toBe(100 - 5 - 7);
    expect(summary.bagCount).toBe(81);
    expect(summary.opponentRackCount).toBe(7);
    expect(summary.letters.find((l) => l.symbol === 'Q')?.remaining).toBe(0);
    expect(summary.letters.find((l) => l.symbol === 'Z')?.remaining).toBe(0);
    expect(summary.letters.find((l) => l.symbol === BLANK)?.remaining).toBe(0);
    expect(summary.letters.find((l) => l.symbol === 'A')?.remaining).toBe(8);
    expect(summary.letters.find((l) => l.symbol === 'C')?.remaining).toBe(1);
    expect(summary.letters.find((l) => l.symbol === 'T')?.remaining).toBe(5);
    expect(summary.letters.find((l) => l.symbol === 'O')?.remaining).toBe(6);
    expect(summary.letters.find((l) => l.symbol === 'E')?.remaining).toBe(10);
  });

  test('when bag is empty, every unseen tile is on opponent racks', () => {
    const position = {
      ...newPosition(2, DEFAULT_LEXICON_KEY),
      board: boardWith([{ from: 'g8', letters: 'CATS' }]),
      bag: 0,
    };
    const summary = unseenTiles(position, tileIds('RETAINS'));
    expect(summary.bagCount).toBe(0);
    expect(summary.opponentRackCount).toBe(summary.unseenTotal);
  });
});

describe('extractBoardWords', () => {
  test('extracts across and down words with start coordinates and uppercase blanks', () => {
    const board = boardWith([
      { from: 'g8', letters: 'CaTS' },
      { from: 'i8', letters: 'TOE', down: true },
    ]);
    const words = extractBoardWords(board);
    expect(words).toEqual([
      { word: 'CATS', start: 'g8', direction: 'across', length: 4 },
      { word: 'TOE', start: 'i8', direction: 'down', length: 3 },
    ]);
  });

  test('returns empty list for an empty board', () => {
    expect(extractBoardWords(EMPTY_BOARD)).toEqual([]);
  });
});
