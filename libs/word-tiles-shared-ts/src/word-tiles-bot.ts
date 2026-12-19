import { present } from '@pkgs/assert-root-shared-ts/present';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { formatProposal } from './word-tiles-action';
import {
  bestExchangePlan,
  leaveEquity,
  rankMovesByEquity,
} from './word-tiles-equity';
import { parseHand } from './word-tiles-hidden';
import type { Lexicon } from './word-tiles-lexicon';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import type { WordTilesPosition } from './word-tiles-position';
import { RULESET } from './word-tiles-ruleset';

export const BOT_BUDGETS: Readonly<Record<BotDifficulty, number>> = {
  easy: 5_000,
  medium: 40_000,
  hard: 300_000,
};

function pick<T>(items: readonly T[], random: () => number): T {
  return present(
    items[Math.min(items.length - 1, Math.floor(random() * items.length))],
    'items[ Math.min(items.length - 1, Math.floor(random() * items.length)) ]'
  );
}

export function leavePenalty(rack: readonly number[]): number {
  return -leaveEquity(rack);
}

function selectEasy(
  moves: readonly GeneratedMove[],
  random: () => number
): GeneratedMove {
  const nonBingos = moves.filter((m) => m.tiles.length < RULESET.rackSize);
  const pool = nonBingos.length > 0 ? nonBingos : moves;
  const ranked = [...pool].sort((a, b) => b.score - a.score);
  return pick(ranked.slice(Math.floor(ranked.length / 2)), random);
}

function selectMedium(
  moves: readonly GeneratedMove[],
  random: () => number
): GeneratedMove {
  const ranked = [...moves].sort((a, b) => b.score - a.score);
  return pick(ranked.slice(0, 3), random);
}

function selectHard(
  moves: readonly GeneratedMove[],
  rack: readonly number[],
  bagCount: number,
  random: () => number
):
  | { readonly kind: 'place'; readonly move: GeneratedMove }
  | {
      readonly kind: 'exchange';
      readonly tiles: readonly number[];
    } {
  const ranked = rankMovesByEquity(moves, rack, bagCount);
  const top = present(ranked[0], 'ranked[0]');
  const exchange = bestExchangePlan(rack, bagCount);
  if (
    exchange !== null &&
    top.move.score < 16 &&
    exchange.equity > top.equity + 4
  ) {
    return { kind: 'exchange', tiles: exchange.discard };
  }
  const tied = ranked.filter((entry) => entry.equity >= top.equity - 0.1);
  return { kind: 'place', move: pick(tied, random).move };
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
    ruleset: position.ruleset,
    rack,
    trie: lexicon.trie,
    budget: BOT_BUDGETS[difficulty],
  });
  if (search.moves.length > 0) {
    const size = Math.sqrt(position.board.length);
    if (difficulty === 'easy')
      return formatProposal(
        {
          kind: 'place',
          tiles: selectEasy(search.moves, random).tiles,
        },
        size
      );
    if (difficulty === 'medium')
      return formatProposal(
        {
          kind: 'place',
          tiles: selectMedium(search.moves, random).tiles,
        },
        size
      );
    const choice = selectHard(search.moves, rack, position.bag, random);
    return choice.kind === 'exchange'
      ? formatProposal({ kind: 'exchange', tiles: choice.tiles })
      : formatProposal({ kind: 'place', tiles: choice.move.tiles }, size);
  }
  const fallbackExchange = bestExchangePlan(rack, position.bag);
  if (fallbackExchange !== null)
    return formatProposal({
      kind: 'exchange',
      tiles: fallbackExchange.discard,
    });
  return 'pass';
}
