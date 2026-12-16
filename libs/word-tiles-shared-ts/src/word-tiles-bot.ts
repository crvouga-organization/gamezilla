import { present } from '@pkgs/assert-root-shared-ts/present';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { formatProposal } from './word-tiles-action';
import { bonusSquareAt, neighbours } from './word-tiles-board';
import { parseHand } from './word-tiles-hidden';
import type { Lexicon } from './word-tiles-lexicon';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import type { WordTilesPosition } from './word-tiles-position';
import { RULESET } from './word-tiles-ruleset';
import { BLANK, rackValue, tileOf } from './word-tiles-tiles';

export const BOT_BUDGETS: Readonly<Record<BotDifficulty, number>> = {
  easy: 5_000,
  medium: 40_000,
  hard: 300_000,
};

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
const AWKWARD_DUPLICATES = new Set(['V', 'Q', 'X', 'J', 'Z', 'W', 'K', 'Y']);
const LEAVE_ADJUSTMENTS: ReadonlyMap<string, number> = new Map([
  ['S', -7],
  ['E', -1],
  ['R', -1],
  ['T', -0.5],
  ['N', -0.5],
  ['V', 3],
  ['W', 2],
  ['F', 1.5],
  ['B', 1],
]);

type ScoredCandidate = {
  readonly move: GeneratedMove;
  readonly equity: number;
};

function pick<T>(items: readonly T[], random: () => number): T {
  return present(
    items[Math.min(items.length - 1, Math.floor(random() * items.length))],
    'items[ Math.min(items.length - 1, Math.floor(random() * items.length)) ]'
  );
}

function balancePenalty(nonBlank: readonly string[]): number {
  const vowels = nonBlank.filter((s) => VOWELS.has(s)).length;
  const consonants = nonBlank.length - vowels;
  const skew = Math.abs(vowels - consonants) * 1.5;
  const extreme =
    nonBlank.length >= 3 && (vowels === 0 || consonants === 0) ? 5 : 0;
  return skew + extreme;
}

export function leavePenalty(rack: readonly number[]): number {
  const symbols = rack.map((id) => tileOf(id)?.symbol ?? '');
  const blanks = symbols.filter((s) => s === BLANK).length;
  const nonBlank = symbols.filter((s) => s !== BLANK && s !== '');
  const counts = new Map<string, number>();
  let penalty = balancePenalty(nonBlank) - blanks * 22;
  for (const symbol of nonBlank) {
    counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
    penalty += LEAVE_ADJUSTMENTS.get(symbol) ?? 0;
  }
  for (const [symbol, count] of counts) {
    if (count <= 1) continue;
    const weight = AWKWARD_DUPLICATES.has(symbol)
      ? 4
      : symbol === 'S'
        ? 1
        : 2.5;
    penalty += (count - 1) * weight;
  }
  if (counts.has('Q') && !counts.has('U')) penalty += 10;
  return penalty;
}

function remainingRack(
  rack: readonly number[],
  move: GeneratedMove
): readonly number[] {
  const used = new Set(move.tiles.map((t) => t.tile));
  return rack.filter((id) => !used.has(id));
}

function defensePenalty(
  position: WordTilesPosition,
  move: GeneratedMove
): number {
  if (position.bag === 0) return 0;
  const placed = new Set(move.tiles.map((t) => t.cell));
  const exposed = new Set<number>();
  for (const tile of move.tiles) {
    for (const next of neighbours(tile.cell)) {
      if (position.board[next] === '.' && !placed.has(next)) exposed.add(next);
    }
  }
  let penalty = 0;
  for (const cell of exposed) {
    const bonus = bonusSquareAt(cell);
    if (bonus === 'TW') penalty += 8;
    else if (bonus === 'DW') penalty += 4;
  }
  return penalty;
}

function evaluateCandidate(
  position: WordTilesPosition,
  rack: readonly number[],
  move: GeneratedMove,
  difficulty: BotDifficulty
): ScoredCandidate {
  const remaining = remainingRack(rack, move);
  if (difficulty === 'easy') return { move, equity: move.score };
  const endgame = position.bag === 0 && remaining.length === 0 ? 25 : 0;
  const leave =
    position.bag === 0
      ? rackValue(remaining) * 0.6
      : leavePenalty(remaining) * (difficulty === 'medium' ? 0.65 : 1);
  const defense =
    defensePenalty(position, move) * (difficulty === 'hard' ? 1 : 0.4);
  return {
    move,
    equity: move.score - leave + endgame - defense,
  };
}

function select(input: {
  readonly position: WordTilesPosition;
  readonly moves: readonly GeneratedMove[];
  readonly rack: readonly number[];
  readonly difficulty: BotDifficulty;
  readonly random: () => number;
}): ScoredCandidate {
  const { position, moves, rack, difficulty, random } = input;
  const ranked = moves
    .map((move) => evaluateCandidate(position, rack, move, difficulty))
    .sort((a, b) => b.equity - a.equity || b.move.score - a.move.score);
  const top = present(ranked[0], 'ranked[0]');
  if (difficulty === 'easy')
    return pick(ranked.slice(0, Math.min(8, ranked.length)), random);
  if (difficulty === 'medium') {
    const window = ranked
      .filter((item) => top.equity - item.equity <= 12)
      .slice(0, 3);
    return pick(window.length > 0 ? window : [top], random);
  }
  const ties = ranked.filter((item) => top.equity - item.equity <= 0.5);
  return pick(ties, random);
}

function exchangeChoice(rack: readonly number[]): readonly number[] {
  let keptS = false;
  const out: number[] = [];
  for (const id of rack) {
    const symbol = tileOf(id)?.symbol ?? '';
    if (symbol === BLANK) continue;
    if (symbol === 'S' && !keptS) {
      keptS = true;
      continue;
    }
    out.push(id);
  }
  return out.length > 0 ? out : rack;
}

function shouldExchange(
  position: WordTilesPosition,
  best: ScoredCandidate,
  difficulty: BotDifficulty
): boolean {
  if (difficulty === 'easy' || position.bag < RULESET.exchangeMinimumBag)
    return false;
  const threshold = difficulty === 'hard' ? -10 : -14;
  return best.move.score <= 8 && best.equity <= threshold;
}

export function chooseWordTilesProposal(input: {
  readonly position: WordTilesPosition;
  readonly hand: string;
  readonly lexicon: Lexicon;
  readonly difficulty: BotDifficulty;
  readonly random: () => number;
}): string | null {
  const { position, lexicon, difficulty, random } = input;
  if (position.ended !== null) return null;
  const rack = parseHand(input.hand);
  if (rack === null) throw new Error('a bot was given an unreadable rack');
  const search = generateMoves({
    board: position.board,
    rack,
    trie: lexicon.trie,
    budget: BOT_BUDGETS[difficulty],
  });
  if (search.moves.length > 0) {
    const chosen = select({
      position,
      moves: search.moves,
      rack,
      difficulty,
      random,
    });
    if (!shouldExchange(position, chosen, difficulty))
      return formatProposal({ kind: 'place', tiles: chosen.move.tiles });
  }
  if (position.bag >= RULESET.exchangeMinimumBag && rack.length > 0)
    return formatProposal({ kind: 'exchange', tiles: exchangeChoice(rack) });
  return 'pass';
}
