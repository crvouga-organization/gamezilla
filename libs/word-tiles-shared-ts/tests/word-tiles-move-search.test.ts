import { expect, test } from 'bun:test';
import { sizeFor } from '@libs/word-tiles-shared-ts/word-tiles-board';
import { sha256Hex } from '@libs/word-tiles-shared-ts/word-tiles-lexicon-codec';
import {
  type GeneratedMove,
  generateMoves,
} from '@libs/word-tiles-shared-ts/word-tiles-moves';
import {
  evaluatePlacement,
  unknownWords,
} from '@libs/word-tiles-shared-ts/word-tiles-placement';
import { EMPTY_BOARD } from '@libs/word-tiles-shared-ts/word-tiles-position';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { boardWith, idsOf, lexicon } from './word-tiles-fixtures';

const RACKS = [
  'RETAIN?',
  'QUOTES?',
  'AEINRST',
  'JUMBOS?',
  'WAXYEN?',
  'DOGMAS?',
  'FLIRTED',
  'BICKER?',
] as const;

function boardAfter(board: string, move: GeneratedMove): string {
  const cells = board.split('');
  for (const { cell, letter, blank } of move.placed)
    cells[cell] = blank ? letter.toLowerCase() : letter;
  return cells.join('');
}

test.each(['r1', 'modern', 'mini', 'super'])(
  'on the %s board every generated move spells known words and scores what the rules give it',
  async (ruleset) => {
    const { trie, has } = await lexicon();
    let board = '.'.repeat(sizeFor(ruleset) ** 2);
    let checked = 0;
    for (const [turn, letters] of RACKS.entries()) {
      const rack = idsOf(letters, new Set());
      const search = { board, ruleset, rack, trie, budget: 20_000 };
      const { moves } = generateMoves(search);
      const every = Math.ceil(moves.length / 250);
      for (const move of moves.filter((_, at) => at % every === 0)) {
        const judged = evaluatePlacement(board, move.placed, ruleset);
        expect(judged.ok && judged.score.total).toBe(move.score);
        expect(judged.ok && unknownWords(judged.score, has)).toEqual([]);
        checked++;
      }
      const chosen = present(
        moves.findLast((move) => move.placed.some(({ blank }) => blank)) ??
          moves.at(turn * -97),
        'a move to play'
      );
      board = boardAfter(board, chosen);
    }
    expect(checked).toBeGreaterThan(800);
    expect(board).toMatch(/[a-z]/);
  }
);

const MIDGAME = boardWith([
  ['d8', 'across', 'QUoTED'],
  ['g5', 'down', 'BRAT'],
  ['i8', 'down', 'DaRE'],
]);

test.each([
  [
    'RETAIN?',
    { budget: 300_000 },
    { count: 13_153, complete: true },
    'd588e25cc63818bba9fa9f2b13650eb038324349e1156ef8246ec2c51c2d64f1',
  ],
  [
    'AAES??',
    { budget: 60_000 },
    { count: 2_997, complete: false },
    'f1b9cbdbd7c3b77fea3d2166bc613538926589ccb6383e3e27e28c705a678c09',
  ],
  [
    'EEEETTT',
    { budget: 300_000 },
    { count: 53, complete: true },
    '50a6817ef6b63193981d3977c5f8d3b429f714be7732dffa184b672ecc12ecd6',
  ],
  [
    'RETAIN?',
    { budget: 300_000, maxMoves: 25 },
    { count: 25, complete: false },
    'd3168811542e0bc7dc809b6284a3be12ced00f1fc73ac4482c2b7deaae553ebb',
  ],
] as const)(
  'rack %s with %o finds the same moves with the same tiles in the same order as ever',
  async (letters, limits, { count, complete }, digest) => {
    const { trie } = await lexicon();
    const rack = idsOf(letters, new Set());
    const search = generateMoves({ board: MIDGAME, rack, trie, ...limits });
    expect(search.moves).toHaveLength(count);
    expect(search.complete).toBe(complete);
    expect(await sha256Hex(JSON.stringify(search.moves))).toBe(digest);
  }
);

test('a smaller budget finds the first moves a larger one finds and admits it stopped', async () => {
  const { trie } = await lexicon();
  const rack = idsOf('AAES??', new Set());
  const search = { board: MIDGAME, rack, trie };
  const full = generateMoves({ ...search, budget: 60_000 }).moves;
  for (const budget of [1, 2, 500.5, 4_000, 20_000, 59_999]) {
    const { moves, complete } = generateMoves({ ...search, budget });
    expect(complete).toBe(false);
    expect(moves).toEqual(full.slice(0, moves.length));
  }
});

test('a search that needs exactly its budget cannot claim it was complete', async () => {
  const { trie } = await lexicon();
  const search = { board: EMPTY_BOARD, rack: idsOf('AT', new Set()), trie };
  const steps = Array.from({ length: 60 }, (_, at) => at + 1).find(
    (budget) => generateMoves({ ...search, budget }).complete
  );
  const enough = present(steps, 'a budget that completes');
  const { moves } = generateMoves({ ...search, budget: enough });
  expect(moves).toHaveLength(8);
  expect(generateMoves({ ...search, budget: enough - 1 })).toEqual({
    moves,
    complete: false,
  });
});

test('equal letters are played from the end of the rack, each before a blank takes its place', async () => {
  const { trie } = await lexicon();
  const [first = -1, second = -1, blank = -1] = idsOf('AA?', new Set());
  const { moves } = generateMoves({
    board: EMPTY_BOARD,
    rack: [first, second, blank],
    trie,
    budget: 10_000,
  });
  const played = moves
    .filter(({ placed }) => placed.every(({ letter }) => letter === 'A'))
    .map(({ tiles }) => tiles.map(({ tile }) => tile));
  expect(played).toHaveLength(12);
  for (const [at, tiles] of played.entries())
    expect(tiles).toEqual(
      present(
        [
          [second, first],
          [second, blank],
          [blank, second],
        ][at % 3],
        'the tiles in turn'
      )
    );
});
