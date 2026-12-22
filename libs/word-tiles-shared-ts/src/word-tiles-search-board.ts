import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  bonusSquareAt,
  letterMultiplier,
  wordMultiplier,
} from './word-tiles-board';
import { boardIsEmpty } from './word-tiles-placement';
import { letterPoints } from './word-tiles-tiles';
import {
  ANY_LETTER,
  LETTER_COUNT,
  ROOT_NODE,
  type WordTrie,
} from './word-tiles-trie';

export const LETTERS: readonly string[] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
export const LETTER_POINTS: readonly number[] = LETTERS.map(letterPoints);

export const EMPTY_CELL = -1;
export const NO_CROSSING = -1;

const MAX_BOARD_DIMENSION = 21;

export type SearchAxis = {
  readonly step: number;
  readonly lineStep: number;
  readonly allowed: Int32Array;
  readonly crossing: Int32Array;
};

export type SearchBoard = {
  readonly size: number;
  readonly letters: Int8Array;
  readonly points: Uint8Array;
  readonly letterTimes: Uint8Array;
  readonly wordTimes: Uint8Array;
  readonly anchors: Uint8Array;
  readonly axes: readonly [SearchAxis, SearchAxis];
};

type BoardLetters = Pick<SearchBoard, 'size' | 'letters' | 'points'>;

type Run = {
  readonly first: number;
  readonly step: number;
  readonly length: number;
};

export function runLength(
  letters: Int8Array,
  cell: number,
  step: number,
  room: number
): number {
  let length = 0;
  for (let n = 1; n <= room; n++) {
    if (letters[cell + step * n] === EMPTY_CELL) break;
    length = n;
  }
  return length;
}

export function walkRun(
  trie: WordTrie,
  from: number,
  letters: Int8Array,
  { first, step, length }: Run
): number {
  let node = from;
  for (let n = 0; n < length && node !== -1; n++)
    node = trie.child(node, letters[first + step * n] ?? EMPTY_CELL);
  return node;
}

function runPoints(points: Uint8Array, { first, step, length }: Run): number {
  let total = 0;
  for (let n = 0; n < length; n++) total += points[first + step * n] ?? 0;
  return total;
}

function lettersThatFit(
  trie: WordTrie,
  letters: Int8Array,
  before: Run,
  after: Run
): number {
  const prefix = walkRun(trie, ROOT_NODE, letters, before);
  if (prefix === -1) return 0;
  let fitting = 0;
  trie.forEachChild(prefix, (letter, child) => {
    const end = walkRun(trie, child, letters, after);
    if (end !== -1 && trie.terminal(end)) fitting |= 1 << letter;
  });
  return fitting;
}

function searchAxis(
  { size, letters, points }: BoardLetters,
  trie: WordTrie,
  anchors: Uint8Array,
  [step, lineStep]: readonly [number, number]
): SearchAxis {
  const allowed = new Int32Array(letters.length).fill(ANY_LETTER);
  const crossing = new Int32Array(letters.length).fill(NO_CROSSING);
  for (let line = 0; line < size; line++)
    for (let index = 0; index < size; index++) {
      const cell = line * lineStep + index * step;
      if (letters[cell] !== EMPTY_CELL) continue;
      const above = runLength(letters, cell, -lineStep, line);
      const below = runLength(letters, cell, lineStep, size - 1 - line);
      if (above + below === 0) continue;
      const before = {
        first: cell - lineStep * above,
        step: lineStep,
        length: above,
      };
      const after = { first: cell + lineStep, step: lineStep, length: below };
      anchors[cell] = 1;
      allowed[cell] = lettersThatFit(trie, letters, before, after);
      crossing[cell] = runPoints(points, before) + runPoints(points, after);
    }
  return { step, lineStep, allowed, crossing };
}

function readLetters(board: string, size: number): BoardLetters {
  const letters = new Int8Array(board.length).fill(EMPTY_CELL);
  const points = new Uint8Array(board.length);
  for (let cell = 0; cell < board.length; cell++) {
    const shown = board[cell] ?? '.';
    if (shown === '.') continue;
    const upper = shown.toUpperCase();
    const letter = upper.charCodeAt(0) - 65;
    assert.inRange(
      letter,
      0,
      LETTER_COUNT - 1,
      'a word tiles board holds only letters and empty cells'
    );
    letters[cell] = letter;
    points[cell] = shown === upper ? (LETTER_POINTS[letter] ?? 0) : 0;
  }
  return { size, letters, points };
}

export function searchBoardOf(
  board: string,
  ruleset: string,
  trie: WordTrie
): SearchBoard {
  const size = Math.sqrt(board.length);
  assert.positiveInteger(
    size,
    'word tiles board dimension must be a positive integer'
  );
  assert.inRange(
    size,
    1,
    MAX_BOARD_DIMENSION,
    'word tiles board dimension must be within supported bounds'
  );
  const lettered = readLetters(board, size);
  const letterTimes = new Uint8Array(board.length);
  const wordTimes = new Uint8Array(board.length);
  const anchors = new Uint8Array(board.length);
  for (let cell = 0; cell < board.length; cell++) {
    const square = bonusSquareAt(cell, size, ruleset);
    letterTimes[cell] = letterMultiplier(square);
    wordTimes[cell] = wordMultiplier(square);
  }
  if (boardIsEmpty(board)) anchors[Math.floor(board.length / 2)] = 1;
  return {
    ...lettered,
    letterTimes,
    wordTimes,
    anchors,
    axes: [
      searchAxis(lettered, trie, anchors, [1, size]),
      searchAxis(lettered, trie, anchors, [size, 1]),
    ],
  };
}
