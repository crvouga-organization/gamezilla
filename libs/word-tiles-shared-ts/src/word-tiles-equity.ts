import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { bonusSquareAt, neighbours } from './word-tiles-board';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import { isOccupied } from './word-tiles-placement';
import { RULESET } from './word-tiles-ruleset';
import { BLANK, rackValue, tileOf } from './word-tiles-tiles';
import type { WordTrie } from './word-tiles-trie';

const SINGLE_LEAVE: Readonly<Record<string, number>> = {
  '?': 24.5,
  S: 7.8,
  Z: 5.0,
  X: 3.2,
  E: 1.8,
  R: 1.2,
  H: 1.1,
  C: 0.9,
  N: 0.8,
  A: 0.7,
  M: 0.5,
  T: 0.4,
  D: 0.2,
  L: -0.2,
  I: -0.3,
  P: -0.4,
  K: -0.5,
  Y: -0.6,
  B: -1.5,
  O: -1.7,
  G: -1.8,
  F: -2.0,
  J: -2.8,
  W: -3.5,
  U: -3.8,
  V: -5.5,
  Q: -6.8,
};

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
const BINGO_STEM = new Set(['A', 'E', 'I', 'N', 'R', 'S', 'T']);

function duplicateAdjustment(counts: ReadonlyMap<string, number>): number {
  let delta = 0;
  for (const [symbol, count] of counts) {
    if (count <= 1) continue;
    if (symbol === BLANK) delta += (count - 1) * 2.0;
    else if (symbol === 'S') delta -= (count - 1) * 1.5;
    else delta -= (count - 1) * 3.2;
  }
  return delta;
}

function synergyAdjustment(
  symbols: readonly string[],
  counts: ReadonlyMap<string, number>
): number {
  let delta = 0;
  if (counts.has('Q')) delta += counts.has('U') ? 4.5 : -4.0;
  const nonBlanks = symbols.filter((s) => s !== BLANK);
  const vowels = nonBlanks.filter((s) => VOWELS.has(s)).length;
  const consonants = nonBlanks.length - vowels;
  if (nonBlanks.length >= 3 && (vowels === 0 || consonants === 0)) delta -= 4.0;
  else delta -= Math.max(0, Math.abs(vowels - consonants) - 1) * 0.8;
  const stemHits = [...counts.keys()].filter((s) => BINGO_STEM.has(s)).length;
  if (stemHits >= 4) delta += 2.5;
  else if (stemHits === 3) delta += 1.0;
  return delta;
}

export function leaveEquity(rackIds: readonly number[], bagCount = 50): number {
  if (bagCount === 0) {
    return rackIds.length === 0 ? 10 : -1.5 * rackValue(rackIds);
  }
  if (rackIds.length === 0) return 0;
  const symbols: string[] = [];
  const counts = new Map<string, number>();
  let total = 0;
  for (const id of rackIds) {
    const symbol = tileOf(id)?.symbol ?? '';
    if (symbol === '') continue;
    symbols.push(symbol);
    counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
    total += SINGLE_LEAVE[symbol] ?? 0;
  }
  total += duplicateAdjustment(counts) + synergyAdjustment(symbols, counts);
  return Math.round(total * 10) / 10;
}

export type EvaluatedMove = {
  readonly move: GeneratedMove;
  readonly leave: number;
  readonly equity: number;
  readonly remainingRack: readonly number[];
};

type Leave = Pick<EvaluatedMove, 'leave' | 'remainingRack'>;

function leaveAfter(
  move: GeneratedMove,
  rackIds: readonly number[],
  bagCount: number
): Leave {
  const used = new Set(move.tiles.map((t) => t.tile));
  const remainingRack = rackIds.filter((id) => !used.has(id));
  return { leave: leaveEquity(remainingRack, bagCount), remainingRack };
}

function equityOf(move: GeneratedMove, leave: number): number {
  return Math.round((move.score + leave) * 10) / 10;
}

function withLeave(
  move: GeneratedMove,
  { leave, remainingRack }: Leave
): EvaluatedMove {
  return { move, leave, equity: equityOf(move, leave), remainingRack };
}

export function evaluateMoveEquity(
  move: GeneratedMove,
  rackIds: readonly number[],
  bagCount: number
): EvaluatedMove {
  return withLeave(move, leaveAfter(move, rackIds, bagCount));
}

function usedPlaces(move: GeneratedMove, rackIds: readonly number[]): number {
  return move.tiles.reduce(
    (used, { tile }) => used | (1 << rackIds.indexOf(tile)),
    0
  );
}

export function movesNearBestEquity(
  moves: readonly GeneratedMove[],
  rackIds: readonly number[],
  bagCount: number,
  margin: number
): readonly EvaluatedMove[] {
  assert.inRange(
    rackIds.length,
    0,
    31,
    'each place in the rack needs its own bit'
  );
  const leaves = new Map<number, Leave>();
  const leaveOf = (move: GeneratedMove): Leave => {
    const used = usedPlaces(move, rackIds);
    const known = leaves.get(used) ?? leaveAfter(move, rackIds, bagCount);
    leaves.set(used, known);
    return known;
  };
  const equities = moves.map((move) => equityOf(move, leaveOf(move).leave));
  const best = equities.reduce((a, b) => Math.max(a, b), -Infinity);
  return moves
    .filter((_, at) => (equities[at] ?? best) >= best - margin)
    .map((move) => withLeave(move, leaveOf(move)))
    .sort((a, b) =>
      b.equity !== a.equity ? b.equity - a.equity : b.move.score - a.move.score
    );
}

export type ExchangePlan = {
  readonly keep: readonly number[];
  readonly discard: readonly number[];
  readonly equity: number;
};

export function bestExchangePlan(
  rackIds: readonly number[],
  bagCount: number
): ExchangePlan | null {
  if (bagCount < RULESET.exchangeMinimumBag || rackIds.length === 0)
    return null;
  const totalMasks = 1 << rackIds.length;
  let best: ExchangePlan | null = null;
  for (let mask = 1; mask < totalMasks; mask++) {
    const keep: number[] = [];
    const discard: number[] = [];
    for (let i = 0; i < rackIds.length; i++) {
      const id = present(rackIds[i], 'rackIds[i]');
      if ((mask & (1 << i)) !== 0) discard.push(id);
      else keep.push(id);
    }
    const equity = leaveEquity(keep, bagCount) - 1.5;
    if (best === null || equity > best.equity) {
      best = { keep, discard, equity };
    }
  }
  return best;
}

export function openTripleWordRisk(
  beforeBoard: string,
  afterBoard: string,
  ruleset = 'r1'
): number {
  let newlyOpened = 0;
  for (let cell = 0; cell < afterBoard.length; cell++) {
    if (bonusSquareAt(cell, Math.sqrt(afterBoard.length), ruleset) !== 'TW')
      continue;
    if (isOccupied(afterBoard, cell)) continue;
    const beforeAdjacent = neighbours(cell, Math.sqrt(afterBoard.length)).some(
      (n) => isOccupied(beforeBoard, n)
    );
    if (beforeAdjacent) continue;
    const afterAdjacent = neighbours(cell, Math.sqrt(afterBoard.length)).some(
      (n) => isOccupied(afterBoard, n)
    );
    if (afterAdjacent) newlyOpened++;
  }
  return newlyOpened;
}

export type RackBenchmark = {
  readonly bestScore: number;
  readonly bestMove: GeneratedMove | null;
  readonly hasSevenTilePlay: boolean;
};

export function benchmarkRack(input: {
  readonly board: string;
  readonly ruleset?: string;
  readonly rack: readonly number[];
  readonly trie: WordTrie;
  readonly budget?: number;
}): RackBenchmark {
  const search = generateMoves({
    board: input.board,
    ruleset: input.ruleset ?? 'r1',
    rack: input.rack,
    trie: input.trie,
    budget: input.budget ?? 10_000,
  });
  let bestMove: GeneratedMove | null = null;
  let hasSevenTilePlay = false;
  for (const move of search.moves) {
    if (move.tiles.length === RULESET.rackSize) hasSevenTilePlay = true;
    if (bestMove === null || move.score > bestMove.score) bestMove = move;
  }
  return {
    bestScore: bestMove?.score ?? 0,
    bestMove,
    hasSevenTilePlay,
  };
}
