import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  BOT_DIFFICULTIES,
  type BotDifficulty,
  type GameBots,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type Card,
  cardPoints,
  parseCards,
  QUEEN_OF_SPADES,
  rankOf,
  suitOf,
  writeCards,
} from './hearts-cards';
import { chooseHardMove } from './hearts-hard-bot';
import {
  decodeHearts,
  type HeartsFormat,
  type HeartsPosition,
} from './hearts-position';
import {
  currentTrick,
  legalCards,
  seatToPlay,
  trickWinner,
} from './hearts-tricks';

function pick<T>(options: readonly T[], random: () => number): T {
  return present(
    options[
      Math.min(options.length - 1, Math.floor(random() * options.length))
    ],
    'options[ Math.min(options.length - 1, Math.floor(random() * options.length)) ]'
  );
}

function heartDanger(
  rank: number,
  heartsCount: number,
  format: HeartsFormat
): number {
  if (format === 'spot') {
    if (rank <= 5) return rank * 2;
    const bare = heartsCount <= 3 && rank >= 10 ? 20 : 0;
    return rank * 5 + bare;
  }
  if (rank <= 6) return rank * 2;
  const bare = heartsCount <= 3 && rank >= 10 ? 15 : 0;
  return rank * 4 + bare;
}

function danger(
  card: Card,
  hand: readonly Card[],
  format: HeartsFormat
): number {
  const rank = rankOf(card);
  const suit = suitOf(card);
  const lowSpades = hand.filter(
    (other) => suitOf(other) === 'S' && rankOf(other) < rankOf(QUEEN_OF_SPADES)
  ).length;
  if (card === QUEEN_OF_SPADES) return lowSpades >= 4 ? 36 : 110;
  if (suit === 'S' && rank > rankOf(QUEEN_OF_SPADES)) {
    return lowSpades >= 4 ? 26 : 95;
  }
  const suitCount = hand.filter((other) => suitOf(other) === suit).length;
  if (suit === 'H') return heartDanger(rank, suitCount, format);
  const shortBonus =
    (suit === 'C' || suit === 'D') && suitCount <= 2 ? (3 - suitCount) * 14 : 0;
  return rank * 4 + shortBonus;
}

function passThree(
  hand: readonly Card[],
  format: HeartsFormat,
  random: () => number
): string {
  const ranked = [...hand]
    .map((card) => ({ card, score: danger(card, hand, format) + random() }))
    .sort((a, b) => b.score - a.score);
  return writeCards(ranked.slice(0, 3).map((entry) => entry.card));
}

function winningCard(position: HeartsPosition): Card | null {
  const trick = currentTrick(position);
  if (trick === undefined || trick.cards.length === 4) return null;
  const winner = trickWinner(trick);
  const offset = (winner - trick.leader + 4) % 4;
  return trick.cards[offset] ?? null;
}

function leadCard(
  position: HeartsPosition,
  byRank: readonly Card[],
  random: () => number
): Card {
  const safe = byRank.filter((card) => cardPoints(card, position.format) === 0);
  const pool = safe.length > 0 ? safe : byRank;
  const lowest = present(pool[0], 'pool[0]');
  return pick(
    pool.filter((card) => rankOf(card) === rankOf(lowest)),
    random
  );
}

function discardPriority(card: Card, position: HeartsPosition): number {
  const suit = suitOf(card);
  const rank = rankOf(card);
  const pts = cardPoints(card, position.format);
  if (position.plays.length < 4) {
    return suit === 'S' && rank > 12 ? 120 + rank : rank * 5;
  }
  if (pts > 0) {
    return position.format === 'spot' ? pts * 12 : 70 + rank * 3;
  }
  return suit === 'S' && rank > 12 ? 95 + rank : rank * 3;
}

function discardCard(
  position: HeartsPosition,
  legal: readonly Card[],
  byRank: readonly Card[]
): Card {
  if (legal.includes(QUEEN_OF_SPADES)) return QUEEN_OF_SPADES;
  const ranked = [...byRank].sort(
    (a, b) => discardPriority(b, position) - discardPriority(a, position)
  );
  return present(ranked[0], 'ranked[0]');
}

function followCard(
  position: HeartsPosition,
  legal: readonly Card[],
  byRank: readonly Card[],
  winning: Card
): Card {
  if (
    legal.includes(QUEEN_OF_SPADES) &&
    rankOf(winning) > rankOf(QUEEN_OF_SPADES)
  ) {
    return QUEEN_OF_SPADES;
  }
  const under = byRank.filter((card) => rankOf(card) < rankOf(winning));
  if (under.length > 0) return present(under.at(-1), 'under.at(-1)');
  const clean = byRank.filter(
    (card) => cardPoints(card, position.format) === 0
  );
  if (position.plays.length % 4 === 3) {
    if (clean.length > 0) return present(clean.at(-1), 'clean.at(-1)');
    return position.format === 'spot'
      ? present(byRank[0], 'byRank[0]')
      : present(byRank.at(-1), 'byRank.at(-1)');
  }
  return present((clean.length > 0 ? clean : byRank)[0], 'forced follow');
}

function chooseCard(
  position: HeartsPosition,
  legal: readonly Card[],
  random: () => number
): Card {
  const byRank = [...legal].sort((a, b) => rankOf(a) - rankOf(b));
  const winning = winningCard(position);
  if (winning === null) return leadCard(position, byRank, random);
  const following = legal.every((card) => suitOf(card) === suitOf(winning));
  return following
    ? followCard(position, legal, byRank, winning)
    : discardCard(position, legal, byRank);
}

function chooseMediumOrEasyPlay(
  position: HeartsPosition,
  held: readonly Card[],
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  if (position.phase === 'pass') {
    return difficulty === 'easy'
      ? writeCards(shuffled(held, random).slice(0, 3))
      : passThree(held, position.format ?? 'classic', random);
  }
  const seat = seatToPlay(position);
  const legal = seat === null ? [] : legalCards(position, seat, held);
  if (legal.length === 0) return null;
  return difficulty === 'easy'
    ? pick(legal, random)
    : chooseCard(position, legal, random);
}

export function chooseHeartsDecision(
  text: string,
  difficulty: BotDifficulty,
  random: () => number,
  hand: string | null
): string | null {
  const position = decodeHearts(text);
  const held = hand === null ? null : parseCards(hand);
  if (position === null || held === null) return null;
  return difficulty === 'hard'
    ? chooseHardMove(position, held, random)
    : chooseMediumOrEasyPlay(position, held, difficulty, random);
}

function shuffled(cards: readonly Card[], random: () => number): Card[] {
  const deck = [...cards];
  for (let at = deck.length - 1; at > 0; at -= 1) {
    const other = Math.min(at, Math.floor(random() * (at + 1)));
    [deck[at], deck[other]] = [
      present(deck[other], 'deck[other]'),
      present(deck[at], 'deck[at]'),
    ];
  }
  return deck;
}

export const heartsBots: GameBots = {
  difficulties: BOT_DIFFICULTIES,
  choose: chooseHeartsDecision,
};
