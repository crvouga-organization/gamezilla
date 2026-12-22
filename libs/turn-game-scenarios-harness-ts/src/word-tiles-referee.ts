import {
  chosen,
  nextPick,
  pickBelow,
} from '@libs/game-scenarios-harness-ts/draws';
import { decodeHidden } from '@libs/word-tiles-shared-ts/word-tiles-hidden';
import { requireLexicon } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import { generateMoves } from '@libs/word-tiles-shared-ts/word-tiles-moves';
import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { columnOf, rowOf } from './counting';
import type { Referee } from './referee';
import type { Secret } from './secret-play';
import { letterOn, lettersOn, nameOf, TILE_IDS } from './word-tiles-set';
import type { Kept, WordTable } from './word-tiles-table';
import { afterProposal, openTable, permits, SEATS } from './word-tiles-table';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const JUNK = [
  '',
  'play:',
  'swap:',
  'accept',
  'challenge',
  'swap:0.0',
  'play:h8=0A',
  'PASS',
];

type Opened = WordTable & {
  readonly settings: string;
  readonly lexicon: string;
};

function kept(secret: Secret): Kept {
  const text = typeof secret === 'string' ? secret : '';
  const hidden = [2, 3, 4]
    .map((seats) => decodeHidden(text, seats))
    .find((found) => found !== null);
  const { racks, bag } = present(hidden ?? undefined, 'the tiles of a table');
  return { racks, bag };
}

function open(position: string, secret: Secret): Opened {
  const [, settings = '', lexicon = ''] = position.split('|');
  return {
    ...openTable(settings, kept(secret), requireLexicon(lexicon).has),
    settings,
    lexicon,
  };
}

function rackOf({ racks, turn }: WordTable): readonly number[] {
  return racks[turn] ?? [];
}

function written(
  size: number,
  tiles: readonly {
    readonly cell: number;
    readonly tile: number;
    readonly assigned: string | null;
  }[]
): string {
  return `play:${tiles
    .map(
      ({ cell, tile, assigned }) =>
        `${nameOf(cell, size)}=${String(tile)}${assigned ?? ''}`
    )
    .join('.')}`;
}

function touching({ board, size }: WordTable): readonly number[] {
  const cells = [...board].map((_, cell) => cell);
  if (!/[a-z]/i.test(board)) return [(size * size - 1) / 2];
  const used = (cell: number): boolean => (board[cell] ?? '.') !== '.';
  return cells.filter(
    (cell) =>
      !used(cell) &&
      (used(cell - size) ||
        used(cell + size) ||
        (columnOf(cell, size) > 0 && used(cell - 1)) ||
        (columnOf(cell, size) < size - 1 && used(cell + 1)))
  );
}

function somePlacement(table: WordTable, pick: number): string {
  const { board, size } = table;
  const draws = [1, 2, 3, 4, 5].reduce<number[]>(
    (all) => [...all, nextPick(all.at(-1) ?? pick)],
    [pick]
  );
  const [a = 0, b = 0, c = 0, d = 0, e = 0] = draws;
  const anchor = chosen(touching(table), a);
  const step = b % 2 === 0 ? 1 : size;
  const count = 1 + (c % 4);
  const line = [...board]
    .map((_, cell) => cell)
    .filter((cell) =>
      step === 1
        ? rowOf(cell, size) === rowOf(anchor, size)
        : columnOf(cell, size) === columnOf(anchor, size)
    )
    .filter((cell) => board[cell] === '.');
  const from = Math.max(0, line.indexOf(anchor) - pickBelow(count, d));
  const cells = line.slice(from, from + count);
  const rack = rackOf(table);
  return written(
    size,
    cells.map((cell, at) => {
      const tile = chosen(rack, e + at * (1 + (d % 3)));
      return {
        cell,
        tile,
        assigned: letterOn(tile) === '?' ? chosen([...ALPHABET], e + at) : null,
      };
    })
  );
}

function searched(table: WordTable, pick: number): string {
  let next = pick;
  for (let turn = 0; turn < 40; turn += 1) {
    const proposal = somePlacement(table, next);
    if (permits(table, proposal)) return proposal;
    next = nextPick(next);
  }
  return somePlacement(table, next);
}

function someExchange(table: WordTable, pick: number): string {
  const rack = rackOf(table);
  const count = 1 + pickBelow(rack.length, nextPick(nextPick(pick)));
  const own = rack.slice(0, count);
  return `swap:${(pick % 4 === 0 ? [...own.slice(1), chosen(TILE_IDS, pick)] : own).join('.')}`;
}

function candidate(table: Opened, pick: number): string {
  const kind = nextPick(pick) % 12;
  if (table.offer !== null)
    return chosen(['accept', 'challenge', 'challenge', 'pass'], pick);
  if (table.verdict.winner !== null) return chosen([...JUNK, 'pass'], pick);
  if (kind === 0) return 'pass';
  if (kind === 1) return chosen(JUNK, pick);
  if (kind === 2) return someExchange(table, pick);
  return kind < 6 ? somePlacement(table, pick) : searched(table, pick);
}

function strongPlay(table: Opened, pick: number): string | null {
  if (table.offer !== null) return pick % 3 === 0 ? 'challenge' : 'accept';
  const { moves } = generateMoves({
    board: table.board,
    ruleset: table.settings,
    rack: rackOf(table),
    trie: requireLexicon(table.lexicon).trie,
    budget: 3_000,
    maxMoves: 40,
  });
  const long = [...moves]
    .sort((left, right) => right.tiles.length - left.tiles.length)
    .slice(0, 4);
  if (long.length > 0) return written(table.size, chosen(long, pick).tiles);
  return table.bag.length >= 7 ? `swap:${rackOf(table).join('.')}` : 'pass';
}

type Shown = Kept &
  Pick<WordTable, 'board' | 'scores' | 'scoreless'> & {
    readonly offer: string;
    readonly counts: string;
    readonly fault: string;
  };

function shownText(shown: Shown): string {
  const { board, scores, scoreless, racks, bag, offer, counts, fault } = shown;
  return [
    board,
    `scores ${scores.join(',')} scoreless ${String(scoreless)} offer ${offer}`,
    `racks ${racks.map(lettersOn).join(' ')} counts ${counts}`,
    `bag ${[...bag].sort((left, right) => left - right).join(',')}`,
    fault,
  ].join('\n');
}

export const WORD_TILES_REFEREE: Referee<Opened> = {
  longRun: 24,
  options: [
    'mini',
    'modern',
    'super',
    'short',
    'single',
    'double',
    'five',
    'r1',
    'full',
    'strict',
    'mini',
  ],
  open,
  allows: permits,
  legal: ({ offer, verdict }) => {
    if (verdict.winner !== null) return [];
    return offer === null ? ['pass'] : ['accept', 'challenge'];
  },
  offersSome: ({ offer }) => offer === null,
  idle: ({ offer }) => (offer === null ? 'pass' : 'accept'),
  play: (table, proposal, { secret }) => ({
    ...table,
    ...afterProposal(table, proposal, kept(secret)),
  }),
  nearer: strongPlay,
  candidate,
  turn: ({ turn }) => present(SEATS[turn], 'a seat of the table'),
  verdict: ({ verdict }) => verdict,
  board: (table) =>
    shownText({
      ...table,
      counts: `${table.racks.map((rack) => rack.length).join(',')} ${String(table.bag.length)}`,
      offer: (table.offer ?? [])
        .map(
          ({ cell, letter, blank }) =>
            `${nameOf(cell, table.size)}${blank ? letter.toLowerCase() : letter}`
        )
        .sort()
        .join('.'),
    }),
  shown: (position, secret) => {
    const table = present(decodePosition(position) ?? undefined, 'a position');
    return shownText({
      ...table,
      ...kept(secret),
      counts: `${table.racks.join(',')} ${String(table.bag)}`,
      offer: [...(table.pending ?? '').matchAll(/([a-u]\d+[A-Za-z])/g)]
        .map(([letter]) => letter)
        .sort()
        .join('.'),
      fault: '',
    });
  },
};
