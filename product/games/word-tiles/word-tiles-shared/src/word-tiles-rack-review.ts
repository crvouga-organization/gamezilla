import type { PlacedLetter } from './word-tiles-action';
import type { Lexicon } from './word-tiles-dictionary';
import { evaluateMoveEquity, leaveEquity } from './word-tiles-equity';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import type { WordTilesPosition } from './word-tiles-position';

import { rackTileIds } from './word-tiles-rack-ids';
import { BLANK, TILES } from './word-tiles-tiles';

export function rackComparison(
  before: WordTilesPosition,
  rack: string,
  placed: readonly PlacedLetter[],
  { points, lexicon }: { points: number; lexicon: Lexicon }
) {
  let kept = rack;
  for (const tile of placed) {
    const symbol = tile.blank ? BLANK : tile.letter;
    if (!kept.includes(symbol)) return null;
    kept = kept.replace(symbol, '');
  }
  const ids = rackTileIds(rack);
  const search = generateMoves({
    board: before.board,
    ruleset: before.ruleset,
    rack: ids,
    trie: lexicon.trie,
    budget: 300_000,
  });
  const { best, bingo } = findBest(search.moves);
  if (!best || (!search.complete && best.score < points)) return null;
  const played = points + leaveEquity(rackTileIds(kept), before.bag);
  const equity = evaluateMoveEquity(best, ids, before.bag).equity;
  return {
    best,
    bingo: placed.length < 7 ? bingo : null,
    delta: Math.round((equity - played) * 10) / 10,
    complete: search.complete,
  };
}

function findBest(moves: readonly GeneratedMove[]) {
  let best: GeneratedMove | null = null;
  let bingo: GeneratedMove | null = null;
  for (const candidate of moves) {
    if (
      !best ||
      candidate.score > best.score ||
      (candidate.score === best.score && candidate.tiles.length === 7)
    )
      best = candidate;
    if (
      candidate.tiles.length === 7 &&
      (!bingo || candidate.score > bingo.score)
    )
      bingo = candidate;
  }
  return { best, bingo };
}

function idsForPlaced(placed: readonly PlacedLetter[]): number[] {
  const taken = new Set<number>();
  const ids: number[] = [];
  for (const tile of placed) {
    const symbol = tile.blank ? BLANK : tile.letter;
    const found = TILES.find(
      (entry) => entry.symbol === symbol && !taken.has(entry.id)
    );
    if (found !== undefined) {
      taken.add(found.id);
      ids.push(found.id);
    }
  }
  return ids;
}

export function bestWithSameTiles(
  before: WordTilesPosition,
  placed: readonly PlacedLetter[],
  budget: number,
  lexicon: Lexicon
): GeneratedMove | null {
  const rack = idsForPlaced(placed);
  if (rack.length === 0) return null;
  const search = generateMoves({
    board: before.board,
    ruleset: before.ruleset,
    rack,
    trie: lexicon.trie,
    budget,
  });
  let best: GeneratedMove | null = null;
  for (const candidate of search.moves) {
    if (candidate.tiles.length !== rack.length) continue;
    if (best === null || candidate.score > best.score) best = candidate;
  }
  return best;
}
