import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { PlacedLetter, ProposedTile } from './word-tiles-action';
import { RULESET } from './word-tiles-ruleset';
import {
  EMPTY_CELL,
  LETTER_POINTS,
  LETTERS,
  NO_CROSSING,
  runLength,
  type SearchAxis,
  type SearchBoard,
  searchBoardOf,
  walkRun,
} from './word-tiles-search-board';
import { BLANK, tileOf } from './word-tiles-tiles';
import { LETTER_COUNT, ROOT_NODE, type WordTrie } from './word-tiles-trie';

export type GeneratedMove = {
  readonly tiles: readonly ProposedTile[];
  readonly placed: readonly PlacedLetter[];
  readonly score: number;
};

export type MoveSearch = {
  readonly moves: readonly GeneratedMove[];
  readonly complete: boolean;
};

const BLANK_PILE = LETTER_COUNT;
const STEPS_PER_SLICE = 4_000;

type Rack = {
  readonly piles: readonly (readonly number[])[];
  readonly held: Uint8Array;
  letters: number;
};

type PlacedTiles = {
  readonly places: readonly number[];
  readonly node: Int32Array;
  readonly index: Int32Array;
  readonly letter: Uint8Array;
  readonly pile: Uint8Array;
  readonly fromPile: Uint8Array;
  readonly own: Int32Array;
  readonly wild: Int32Array;
  count: number;
};

type Cursor = { node: number; index: number; own: number; wild: number };

type Line = { readonly axis: SearchAxis; readonly first: number };

type Search = {
  readonly board: SearchBoard;
  readonly trie: WordTrie;
  readonly rack: Rack;
  readonly placed: PlacedTiles;
  readonly cursor: Cursor;
  readonly moves: GeneratedMove[];
  readonly singles: Set<number>;
  readonly maxMoves: number;
  readonly maxSteps: number;
  remainingSteps: number;
};

function rackOf(ids: readonly number[]): Rack {
  const piles = [...LETTERS, BLANK].map((symbol) =>
    ids.filter((id) => tileOf(id)?.symbol === symbol)
  );
  const letters = piles
    .slice(0, LETTER_COUNT)
    .reduce(
      (held, pile, letter) => (pile.length > 0 ? held | (1 << letter) : held),
      0
    );
  return {
    piles,
    held: Uint8Array.from(piles, (pile) => pile.length),
    letters,
  };
}

function noTilesPlaced(size: number): PlacedTiles {
  assert.positiveInteger(size, 'a line of the board must have room for tiles');
  return {
    places: Array.from({ length: size }, (_, at) => at),
    node: new Int32Array(size),
    index: new Int32Array(size),
    letter: new Uint8Array(size),
    pile: new Uint8Array(size),
    fromPile: new Uint8Array(size),
    own: new Int32Array(size),
    wild: new Int32Array(size),
    count: 0,
  };
}

function cellOf({ axis, first }: Line, index: number): number {
  return first + index * axis.step;
}

function placedPoints(
  { board, placed }: Search,
  cell: number,
  at: number
): number {
  if (placed.pile[at] === BLANK_PILE) return 0;
  const points = LETTER_POINTS[placed.letter[at] ?? 0] ?? 0;
  return points * (board.letterTimes[cell] ?? 1);
}

function scoreOf(search: Search, line: Line): number {
  const { board, placed, cursor } = search;
  const { step, crossing } = line.axis;
  const from = placed.index[0] ?? 0;
  const joined = runLength(board.letters, cellOf(line, from), -step, from);
  let letters = 0;
  let times = 1;
  let crossings = 0;
  let next = 0;
  for (let index = from - joined; index < cursor.index; index++) {
    const cell = cellOf(line, index);
    if (board.letters[cell] !== EMPTY_CELL) {
      letters += board.points[cell] ?? 0;
      continue;
    }
    const points = placedPoints(search, cell, next);
    const wordTimes = board.wordTimes[cell] ?? 1;
    const crossed = crossing[cell] ?? NO_CROSSING;
    if (crossed !== NO_CROSSING) crossings += (crossed + points) * wordTimes;
    letters += points;
    times *= wordTimes;
    next++;
  }
  const bonus = placed.count === RULESET.rackSize ? RULESET.sevenTileBonus : 0;
  return letters * times + crossings + bonus;
}

function letterPlaced(
  { placed }: Search,
  line: Line,
  at: number
): PlacedLetter {
  return {
    cell: cellOf(line, placed.index[at] ?? 0),
    letter: present(LETTERS[placed.letter[at] ?? 0], 'placed letter'),
    blank: placed.pile[at] === BLANK_PILE,
  };
}

function tilePlayed(
  { placed, rack }: Search,
  { cell, letter, blank }: PlacedLetter,
  at: number
): ProposedTile {
  const pile = present(rack.piles[placed.pile[at] ?? 0], 'played pile');
  const tile = present(pile[placed.fromPile[at] ?? 0], 'played tile');
  return { cell, tile, assigned: blank ? letter : null };
}

function moveOf(search: Search, line: Line): GeneratedMove {
  const placed = search.placed.places
    .slice(0, search.placed.count)
    .map((at) => letterPlaced(search, line, at));
  return {
    tiles: placed.map((letter, at) => tilePlayed(search, letter, at)),
    placed,
    score: scoreOf(search, line),
  };
}

function foundOnOtherAxis(search: Search, line: Line): boolean {
  const { placed, singles } = search;
  if (placed.count !== 1) return false;
  const blank = placed.pile[0] === BLANK_PILE ? 1 : 0;
  const played = (placed.letter[0] ?? 0) * 2 + blank;
  const key = cellOf(line, placed.index[0] ?? 0) * LETTER_COUNT * 2 + played;
  if (singles.has(key)) return true;
  singles.add(key);
  return false;
}

function recordMove(search: Search, line: Line): void {
  if (foundOnOtherAxis(search, line)) return;
  search.moves.push(moveOf(search, line));
  if (search.moves.length >= search.maxMoves) search.remainingSteps = 0;
}

function offerLetters({ cursor, rack }: Search, letters: number): void {
  cursor.own = letters & rack.letters;
  cursor.wild = (rack.held[BLANK_PILE] ?? 0) > 0 ? letters : 0;
}

function playTile({ cursor, placed, rack, trie }: Search): void {
  const own = cursor.own & -cursor.own;
  const wild = cursor.wild & -cursor.wild;
  const blank = own === 0 || (wild !== 0 && wild < own);
  const bit = blank ? wild : own;
  const letter = 31 - Math.clz32(bit);
  const pile = blank ? BLANK_PILE : letter;
  const left = (rack.held[pile] ?? 0) - 1;
  const at = placed.count;
  placed.node[at] = cursor.node;
  placed.index[at] = cursor.index;
  placed.letter[at] = letter;
  placed.pile[at] = pile;
  placed.fromPile[at] = left;
  placed.own[at] = blank ? cursor.own : cursor.own ^ bit;
  placed.wild[at] = blank ? cursor.wild ^ bit : cursor.wild;
  placed.count = at + 1;
  rack.held[pile] = left;
  if (left === 0 && !blank) rack.letters ^= bit;
  cursor.node = trie.child(cursor.node, letter);
  cursor.index++;
}

function takeBackTile({ cursor, placed, rack }: Search): void {
  assert.ok(placed.count > 0, 'only a placed tile can be taken back');
  const at = placed.count - 1;
  const pile = placed.pile[at] ?? 0;
  placed.count = at;
  rack.held[pile] = (rack.held[pile] ?? 0) + 1;
  if (pile !== BLANK_PILE) rack.letters |= 1 << pile;
  cursor.node = placed.node[at] ?? ROOT_NODE;
  cursor.index = placed.index[at] ?? 0;
  cursor.own = placed.own[at] ?? 0;
  cursor.wild = placed.wild[at] ?? 0;
}

function playNext(search: Search, kept: number): boolean {
  const { cursor, placed } = search;
  for (let count = placed.count; count >= kept; count--) {
    if ((cursor.own | cursor.wild) !== 0) {
      playTile(search);
      return true;
    }
    if (count > kept) takeBackTile(search);
  }
  return false;
}

function passBoardTiles(search: Search, line: Line): boolean {
  const { board, cursor, trie } = search;
  for (let index = cursor.index; index < board.size; index++) {
    const letter = board.letters[cellOf(line, index)] ?? EMPTY_CELL;
    if (letter === EMPTY_CELL) break;
    search.remainingSteps--;
    cursor.node = trie.child(cursor.node, letter);
    cursor.index = index + 1;
    if (cursor.node === -1 || search.remainingSteps <= 0) return false;
  }
  return true;
}

function readCell(search: Search, line: Line, anchor: number): void {
  const { board, cursor, trie } = search;
  if (!passBoardTiles(search, line)) {
    offerLetters(search, 0);
    return;
  }
  search.remainingSteps--;
  if (cursor.index > anchor && trie.terminal(cursor.node))
    recordMove(search, line);
  offerLetters(
    search,
    cursor.index < board.size
      ? trie.letters(cursor.node) &
          (line.axis.allowed[cellOf(line, cursor.index)] ?? 0)
      : 0
  );
}

function extendRight(search: Search, line: Line, anchor: number): void {
  const kept = search.placed.count;
  search.cursor.index = anchor;
  for (let step = 0; step < search.maxSteps; step++) {
    readCell(search, line, anchor);
    if (search.remainingSteps <= 0 || !playNext(search, kept)) return;
  }
}

function endAtAnchor(placed: PlacedTiles, anchor: number): void {
  for (let at = 0; at < placed.count; at++)
    placed.index[at] = anchor - placed.count + at;
}

function extendLeft(
  search: Search,
  line: Line,
  anchor: number,
  room: number
): void {
  const { cursor, placed, trie } = search;
  cursor.node = ROOT_NODE;
  for (let step = 0; step < search.maxSteps; step++) {
    search.remainingSteps--;
    if (search.remainingSteps <= 0) return;
    const node = cursor.node;
    endAtAnchor(placed, anchor);
    extendRight(search, line, anchor);
    if (search.remainingSteps <= 0) return;
    cursor.node = node;
    offerLetters(search, placed.count < room ? trie.letters(node) : 0);
    if (!playNext(search, 0)) return;
  }
}

function openRoom({ board }: Search, line: Line, anchor: number): number {
  let room = 0;
  for (let distance = 1; distance <= anchor; distance++) {
    const cell = cellOf(line, anchor - distance);
    if (board.letters[cell] !== EMPTY_CELL || board.anchors[cell] === 1) break;
    room = distance;
  }
  return room;
}

function searchAnchor(search: Search, line: Line, anchor: number): void {
  const { board, cursor, trie } = search;
  const { step } = line.axis;
  const cell = cellOf(line, anchor);
  const joined = runLength(board.letters, cell, -step, anchor);
  if (joined === 0) {
    extendLeft(search, line, anchor, openRoom(search, line, anchor));
    return;
  }
  cursor.node = walkRun(trie, ROOT_NODE, board.letters, {
    first: cell - step * joined,
    step,
    length: joined,
  });
  if (cursor.node !== -1) extendRight(search, line, anchor);
}

function* searchAxisLines(search: Search, axis: SearchAxis): Generator<void> {
  const { size, anchors } = search.board;
  let pauseAt = search.remainingSteps - STEPS_PER_SLICE;
  for (let at = 0; at < size; at++) {
    const line: Line = { axis, first: at * axis.lineStep };
    for (let index = 0; index < size; index++) {
      if (search.remainingSteps <= 0) return;
      if (anchors[cellOf(line, index)] === 1) searchAnchor(search, line, index);
      if (search.remainingSteps > pauseAt) continue;
      pauseAt = search.remainingSteps - STEPS_PER_SLICE;
      yield;
    }
  }
}

function* searchLines(search: Search): Generator<void> {
  for (const axis of search.board.axes) yield* searchAxisLines(search, axis);
}

export type MoveSearchInput = {
  readonly ruleset?: string;
  readonly board: string;
  readonly rack: readonly number[];
  readonly trie: WordTrie;
  readonly budget: number;
  readonly maxMoves?: number;
};

export type SlicedMoveSearch = {
  readonly think: () => boolean;
  readonly result: () => MoveSearch;
};

const NOTHING_FOUND: MoveSearch = { moves: [], complete: false };

function openSearch(input: MoveSearchInput): Search | null {
  const { trie, budget, maxMoves = Number.POSITIVE_INFINITY } = input;
  if (!(budget > 0 && maxMoves > 0)) return null;
  const board = searchBoardOf(input.board, input.ruleset ?? 'r1', trie);
  return {
    board,
    trie,
    rack: rackOf(input.rack),
    placed: noTilesPlaced(board.size),
    cursor: { node: ROOT_NODE, index: 0, own: 0, wild: 0 },
    moves: [],
    singles: new Set(),
    maxMoves,
    maxSteps: Math.ceil(budget) + 1,
    remainingSteps: budget,
  };
}

function foundSoFar(search: Search): MoveSearch {
  return { moves: [...search.moves], complete: search.remainingSteps > 0 };
}

export function searchMoves(input: MoveSearchInput): SlicedMoveSearch {
  const search = openSearch(input);
  if (search === null)
    return { think: () => true, result: () => NOTHING_FOUND };
  const slices = searchLines(search);
  return {
    think: () => slices.next().done === true,
    result: () => foundSoFar(search),
  };
}

export function generateMoves(input: MoveSearchInput): MoveSearch {
  const search = openSearch(input);
  if (search === null) return NOTHING_FOUND;
  Array.from(searchLines(search));
  return foundSoFar(search);
}
