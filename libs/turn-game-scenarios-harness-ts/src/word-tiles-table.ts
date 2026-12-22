import { numbersBelow, seatAfter } from './counting';
import type { Verdict } from './referee';
import {
  cellNamed,
  letterOn,
  lettersOn,
  sizeOf,
  squareAt,
  valueOf,
  worthOf,
} from './word-tiles-set';

export const SEATS = ['white', 'black', 'red', 'blue'] as const;
const FULL_RACK = 7;
const EXCHANGE_NEEDS = 7;
const SCORELESS_END = 6;

export type Letter = {
  readonly cell: number;
  readonly tile: number;
  readonly letter: string;
  readonly blank: boolean;
};

export type WordTable = {
  readonly layout: string;
  readonly size: number;
  readonly challenges: 'none' | 'single' | 'double' | 'five';
  readonly knows: (word: string) => boolean;
  readonly board: string;
  readonly racks: readonly (readonly number[])[];
  readonly bag: readonly number[];
  readonly scores: readonly number[];
  readonly turn: number;
  readonly scoreless: number;
  readonly offer: readonly Letter[] | null;
  readonly verdict: Verdict;
  readonly fault: string;
};

export type Kept = {
  readonly racks: readonly (readonly number[])[];
  readonly bag: readonly number[];
};

function runs(board: string, size: number): readonly (readonly number[])[] {
  const along = numbersBelow(size);
  const lines = along.flatMap((at) => [
    along.map((step) => at * size + step),
    along.map((step) => step * size + at),
  ]);
  return lines.flatMap((line) =>
    line
      .reduce<number[][]>(
        (parts, cell) => {
          if (board.charAt(cell) === '.') parts.push([]);
          else parts.at(-1)?.push(cell);
          return parts;
        },
        [[]]
      )
      .filter((run) => run.length > 1)
  );
}

export function laid(board: string, letters: readonly Letter[]): string {
  const cells = [...board];
  for (const { cell, letter, blank } of letters)
    cells[cell] = blank ? letter.toLowerCase() : letter;
  return cells.join('');
}

export type Placement = {
  readonly board: string;
  readonly words: readonly string[];
  readonly points: number;
};

export function placement(
  { board, layout, size }: Pick<WordTable, 'board' | 'layout' | 'size'>,
  letters: readonly Letter[]
): Placement | null {
  const fresh = letters.map(({ cell }) => cell);
  if (letters.length === 0 || new Set(fresh).size !== fresh.length) return null;
  if (fresh.some((cell) => board.charAt(cell) !== '.')) return null;
  const after = laid(board, letters);
  const formed = runs(after, size).filter((run) =>
    run.some((cell) => fresh.includes(cell))
  );
  const together = formed.some((run) =>
    fresh.every((cell) => run.includes(cell))
  );
  const first = !/[a-z]/i.test(board);
  const joins = first
    ? fresh.includes((size * size - 1) / 2)
    : formed.some((run) => run.some((cell) => !fresh.includes(cell)));
  if (!together || !joins) return null;
  const pointsOf = (run: readonly number[]): number => {
    const squares = run.map((cell) =>
      fresh.includes(cell) ? squareAt(layout, cell) : '.'
    );
    const sum = run.reduce((total, cell, at) => {
      const times = squares[at] === 'l' ? 2 : squares[at] === 't' ? 3 : 1;
      return total + valueOf(after.charAt(cell)) * times;
    }, 0);
    return (
      sum *
      2 ** squares.filter((square) => square === 'd').length *
      3 ** squares.filter((square) => square === 'T').length
    );
  };
  return {
    board: after,
    words: formed.map((run) =>
      run
        .map((cell) => after.charAt(cell))
        .join('')
        .toUpperCase()
    ),
    points:
      formed.reduce((total, run) => total + pointsOf(run), 0) +
      (letters.length === FULL_RACK ? 50 : 0),
  };
}

function rackOf({ racks, turn }: WordTable): readonly number[] {
  return racks[turn] ?? [];
}

export function lettersIn(
  table: WordTable,
  proposal: string
): readonly Letter[] | null {
  const letters = proposal
    .slice('play:'.length)
    .split('.')
    .map((text): Letter | null => {
      const [, name = '', id = '', chosen = ''] =
        /^([a-u]\d{1,2})=(\d{1,2})([A-Z]?)$/.exec(text) ?? [];
      const cell = cellNamed(name, table.size);
      const tile = Number(id);
      const blank = letterOn(tile) === '?';
      if (cell === null || id === '' || String(tile) !== id) return null;
      if (blank !== (chosen !== '')) return null;
      return { cell, tile, blank, letter: blank ? chosen : letterOn(tile) };
    });
  const read = letters.filter((letter) => letter !== null);
  return read.length === letters.length ? read : null;
}

function holds(table: WordTable, tiles: readonly number[]): boolean {
  return (
    tiles.length > 0 &&
    new Set(tiles).size === tiles.length &&
    tiles.every((tile) => rackOf(table).includes(tile))
  );
}

export function exchanged(proposal: string): readonly number[] {
  return proposal.slice('swap:'.length).split('.').map(Number);
}

function mayPlay(table: WordTable, proposal: string): boolean {
  const letters = lettersIn(table, proposal) ?? [];
  const tiles = letters.map(({ tile }) => tile);
  const placed = holds(table, tiles) ? placement(table, letters) : null;
  return (
    placed !== null &&
    (table.challenges !== 'none' || placed.words.every(table.knows))
  );
}

export function permits(table: WordTable, proposal: string): boolean {
  if (table.verdict.winner !== null) return false;
  if (table.offer !== null)
    return proposal === 'accept' || proposal === 'challenge';
  if (proposal === 'pass') return true;
  if (/^swap:\d+(\.\d+)*$/.test(proposal))
    return (
      table.bag.length >= EXCHANGE_NEEDS && holds(table, exchanged(proposal))
    );
  return proposal.startsWith('play:') && mayPlay(table, proposal);
}

function refilled(
  table: WordTable,
  gone: readonly number[],
  now: Kept
): WordTable {
  const { turn, racks, bag } = table;
  const before = rackOf(table);
  const rack = now.racks[turn] ?? [];
  const drawn = rack.filter((tile) => !before.includes(tile));
  const kept = rack.filter((tile) => before.includes(tile));
  const left = before.filter((tile) => !gone.includes(tile));
  const fair =
    lettersOn(kept) === lettersOn(left) &&
    drawn.length === Math.min(gone.length, bag.length) &&
    drawn.every((tile) => bag.includes(tile));
  return {
    ...table,
    racks: racks.map((own, seat) => (seat === turn ? rack : own)),
    bag: bag.filter((tile) => !drawn.includes(tile)),
    fault: fair ? table.fault : 'the rack was filled against the rules',
  };
}

function leaders(scores: readonly number[]): string {
  const best = Math.max(...scores);
  const seats = SEATS.slice(0, scores.length);
  const first = seats.filter((_, seat) => scores[seat] === best);
  if (first.length === seats.length) return 'draw';
  return first.length === 1 ? String(first[0]) : JSON.stringify(first);
}

function finished(table: WordTable, gained: number): WordTable {
  const { turn, racks, bag, scores } = table;
  const scoreless = gained > 0 ? 0 : table.scoreless + 1;
  const earned = scores.map((score, seat) =>
    seat === turn ? score + gained : score
  );
  const values = racks.map(worthOf);
  const out = racks[turn]?.length === 0 && bag.length === 0;
  if (!out && scoreless < SCORELESS_END)
    return {
      ...table,
      scores: earned,
      scoreless,
      turn: seatAfter(turn, racks.length),
    };
  const all = values.reduce((sum, value) => sum + value, 0);
  const settled = earned.map((score, seat) =>
    out && seat === turn ? score + all : score - (values[seat] ?? 0)
  );
  return {
    ...table,
    scores: settled,
    scoreless,
    verdict: {
      winner: leaders(settled),
      reason: out ? 'rack emptied' : 'six scoreless turns',
    },
  };
}

function placedBy(
  table: WordTable,
  letters: readonly Letter[],
  now: Kept
): WordTable {
  const placed = placement(table, letters);
  if (placed === null) return { ...table, fault: 'an illegal play was kept' };
  const tiles = letters.map(({ tile }) => tile);
  return finished(
    { ...refilled(table, tiles, now), board: placed.board },
    placed.points
  );
}

function answered(table: WordTable, proposal: string, now: Kept): WordTable {
  const letters = table.offer ?? [];
  const seats = table.racks.length;
  const player = table.turn === 0 ? seats - 1 : table.turn - 1;
  const original: WordTable = { ...table, offer: null, turn: player };
  const wrong = placement(original, letters)?.words.some(
    (word) => !table.knows(word)
  );
  if (proposal === 'challenge' && wrong !== false) return finished(original, 0);
  const after = placedBy(original, letters, now);
  if (proposal === 'accept') return after;
  if (table.challenges === 'double' && after.verdict.winner === null)
    return { ...after, turn: seatAfter(after.turn, seats) };
  if (table.challenges !== 'five') return after;
  const scores = after.scores.map((score, seat) =>
    seat === player ? score + 5 : score
  );
  return {
    ...after,
    scores,
    verdict:
      after.verdict.winner === null
        ? after.verdict
        : { ...after.verdict, winner: leaders(scores) },
  };
}

export function afterProposal(
  table: WordTable,
  proposal: string,
  now: Kept
): WordTable {
  if (table.offer !== null) return answered(table, proposal, now);
  if (proposal === 'pass') return finished(table, 0);
  if (proposal.startsWith('swap:')) {
    const tiles = exchanged(proposal);
    const drawn = refilled(table, tiles, now);
    return finished({ ...drawn, bag: [...drawn.bag, ...tiles] }, 0);
  }
  const letters = lettersIn(table, proposal) ?? [];
  if (table.challenges === 'none') return placedBy(table, letters, now);
  return {
    ...table,
    offer: letters,
    turn: seatAfter(table.turn, table.racks.length),
  };
}

export function openTable(
  settings: string,
  hidden: Kept,
  knows: WordTable['knows']
): WordTable {
  const words = settings.split('.');
  const layout = words[0] ?? '';
  const size = sizeOf(layout);
  return {
    layout,
    size,
    challenges:
      (['single', 'double', 'five'] as const).find((mode) =>
        words.includes(mode)
      ) ?? 'none',
    knows,
    board: '.'.repeat(size * size),
    racks: hidden.racks,
    bag: hidden.bag,
    scores: hidden.racks.map(() => 0),
    turn: 0,
    scoreless: 0,
    offer: null,
    verdict: { winner: null, reason: null },
    fault: '',
  };
}
