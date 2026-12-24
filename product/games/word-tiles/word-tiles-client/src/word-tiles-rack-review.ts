import type { PlacedLetter } from '@product/word-tiles-shared/word-tiles-action';
import {
  evaluateMoveEquity,
  leaveEquity,
} from '@product/word-tiles-shared/word-tiles-equity';
import { privateRacks } from '@product/word-tiles-shared/word-tiles-hidden';
import { loadedLexicon } from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  type GeneratedMove,
  generateMoves,
} from '@product/word-tiles-shared/word-tiles-moves';
import {
  decodePosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { rackTileIds } from '@product/word-tiles-shared/word-tiles-puzzle';
import { seatOf } from '@product/word-tiles-shared/word-tiles-ruleset';
import { BLANK } from '@product/word-tiles-shared/word-tiles-tiles';
import type { ReviewRequest } from '@platform/turn-game-shared/game-companion';

export function reviewRacks(
  request: ReviewRequest
): ReadonlyMap<number, string> {
  const result = new Map<number, string>();
  if (!request.viewer || request.quick) return result;
  const seat = seatOf(request.viewer, 4);
  if (seat === null) return result;
  const racks = privateRacks(request.privateHand, seat);
  let remaining = racks.length;
  for (let i = request.moves.length - 1; i >= 0; i--) {
    const before = decodePosition(request.moves[i]?.before ?? '');
    if (before?.turn !== seat || before.pending) continue;
    const rack = racks[--remaining];
    if (rack !== undefined && rack.length === before.racks[seat])
      result.set(i + 1, rack);
  }
  return result;
}

export function rackComparison(
  before: WordTilesPosition,
  rack: string,
  placed: readonly PlacedLetter[],
  points: number
) {
  const lexicon = loadedLexicon(before.lexicon);
  if (!lexicon) return null;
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
