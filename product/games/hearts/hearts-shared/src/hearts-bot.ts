import { present } from '@platform/assert-shared/present';
import type {
  BotDifficulty,
  GameBots,
} from '@platform/turn-game-shared/game-rules';
import { cardPenaltyPoints, cardPoints, QUEEN_OF_SPADES } from './card-values';
import {
  type Card,
  DECK,
  parseCards,
  rankOf,
  suitOf,
  writeCards,
} from './hearts-cards';
import { cardsPerPass } from './hearts-limits';
import {
  decodeHearts,
  type HeartsPosition,
  positionRules,
} from './hearts-position';
import {
  currentTrick,
  penaltyPointsTaken,
  seatToPlay,
  trickWinner,
} from './hearts-tricks';
import { legalCards } from './legal-play';
import { computeDealScores, lowestSeats, matchOver } from './scoring';

function pick<T>(options: readonly T[], random: () => number): T {
  return present(
    options[
      Math.min(options.length - 1, Math.floor(random() * options.length))
    ],
    'options[ Math.min(options.length - 1, Math.floor(random() * options.length)) ]'
  );
}

function danger(card: Card, hand: readonly Card[]): number {
  const rank = rankOf(card);
  const suit = suitOf(card);
  const lowSpades = hand.filter(
    (other) => suitOf(other) === 'S' && rankOf(other) < rankOf(QUEEN_OF_SPADES)
  ).length;
  if (card === QUEEN_OF_SPADES) return lowSpades >= 4 ? 40 : 100;
  if (suit === 'S' && rank > rankOf(QUEEN_OF_SPADES))
    return lowSpades >= 4 ? 30 : 90;
  const shortSuit =
    suit !== 'H' && hand.filter((other) => suitOf(other) === suit).length <= 2;
  return (suit === 'H' ? 20 : 0) + rank * 4 + (shortSuit ? 15 : 0);
}

function rankPass(
  count: number,
  hand: readonly Card[],
  random: () => number
): string {
  const ranked = [...hand]
    .map((card) => ({ card, score: danger(card, hand) + random() }))
    .sort((a, b) => b.score - a.score);
  return writeCards(ranked.slice(0, count).map((entry) => entry.card));
}

function winningCard(position: HeartsPosition): Card | null {
  const trick = currentTrick(position);
  if (trick === undefined || trick.cards.length === 4) return null;
  const winner = trickWinner(trick);
  const offset = (winner - trick.leader + 4) % 4;
  return trick.cards[offset] ?? null;
}

function leadCard(byRank: readonly Card[], random: () => number): Card {
  const safe = byRank.filter((card) => cardPoints(card) === 0);
  const pool = safe.length > 0 ? safe : byRank;
  const lowest = present(pool[0], 'pool[0]');
  return pick(
    pool.filter((card) => rankOf(card) === rankOf(lowest)),
    random
  );
}

function discardCard(legal: readonly Card[], byRank: readonly Card[]): Card {
  if (legal.includes(QUEEN_OF_SPADES)) return QUEEN_OF_SPADES;
  const hearts = byRank.filter((card) => suitOf(card) === 'H');
  return present(
    (hearts.length > 0 ? hearts : byRank).at(-1),
    '(hearts.length > 0 ? hearts : byRank).at(-1)'
  );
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
  )
    return QUEEN_OF_SPADES;
  const under = byRank.filter((card) => rankOf(card) < rankOf(winning));
  if (under.length > 0) return present(under.at(-1), 'under.at(-1)');
  const last = position.plays.length % 4 === 3;
  const pointsOnTable = present(
    currentTrick(position),
    'currentTrick(position)'
  ).cards.some((card) => cardPoints(card) > 0);
  if (last && !pointsOnTable) {
    const clean = byRank.filter((card) => cardPoints(card) === 0);
    return clean.length > 0
      ? present(clean.at(-1), 'clean.at(-1)')
      : present(byRank[0], 'byRank[0]');
  }
  return present(byRank[0], 'byRank[0]');
}

function chooseCard(
  position: HeartsPosition,
  legal: readonly Card[],
  random: () => number
): Card {
  const byRank = [...legal].sort((a, b) => rankOf(a) - rankOf(b));
  const winning = winningCard(position);
  if (winning === null) return leadCard(byRank, random);
  const following = legal.every((card) => suitOf(card) === suitOf(winning));
  return following
    ? followCard(position, legal, byRank, winning)
    : discardCard(legal, byRank);
}

function defend(
  position: HeartsPosition,
  held: readonly Card[],
  legal: readonly Card[]
): Card | undefined {
  const rules = positionRules(position);
  const winner = winningCard(position);
  if (!winner) return pressureQueen(position, held, legal);
  const trick = currentTrick(position);
  if (!trick) return undefined;
  const taker = trickWinner(trick);
  const taken = penaltyPointsTaken(position);
  const threat =
    (taken[taker] ?? 0) >= 13 && taken.filter((n) => n > 0).length === 1;
  const bonus = rules.jackOfDiamonds && trick.cards.includes('JD');
  if (
    !bonus &&
    !(threat && trick.cards.some((c) => cardPenaltyPoints(c, rules) > 0))
  )
    return undefined;
  const suit = suitOf(winner);
  const unseen = DECK.filter(
    (c) =>
      suitOf(c) === suit && !held.includes(c) && !position.plays.includes(c)
  );
  const higher = legal
    .filter((c) => suitOf(c) === suit && rankOf(c) > rankOf(winner))
    .sort((a, b) => rankOf(a) - rankOf(b));
  return (
    higher.find(
      (c) =>
        trick.cards.length === 3 ||
        unseen.every((other) => rankOf(other) < rankOf(c))
    ) ?? higher.at(-1)
  );
}

function chooseMoonOption(
  position: HeartsPosition,
  difficulty: BotDifficulty,
  random: () => number
): 'moon:add' | 'moon:sub' {
  if (difficulty === 'easy') return random() < 0.5 ? 'moon:add' : 'moon:sub';
  const seat = seatToPlay(position);
  if (seat === null) return 'moon:add';
  const rules = positionRules(position);
  const addScores = position.scores.map(
    (s, i) => s + present(computeDealScores(position, 'add')[i], 'add[i]')
  );
  const addEnds = matchOver(addScores, rules);
  const addWins = addEnds && lowestSeats(addScores).includes(seat);
  if (addWins) return 'moon:add';
  if (addEnds && !addWins) return 'moon:sub';
  const myScore = position.scores[seat] ?? 0;
  const maxOther = Math.max(
    ...position.scores.filter((_, index) => index !== seat)
  );
  return myScore > maxOther ? 'moon:sub' : 'moon:add';
}

export function chooseHeartsDecision(
  text: string,
  difficulty: BotDifficulty,
  random: () => number,
  hand: string | null
): string | null {
  const position = decodeHearts(text);
  if (position === null) return null;
  if (position.phase === 'moon')
    return chooseMoonOption(position, difficulty, random);
  const held = hand === null ? null : parseCards(hand);
  if (held === null) return null;
  if (position.phase === 'pass') {
    const count = cardsPerPass(positionRules(position));
    return difficulty === 'easy'
      ? writeCards(shuffled(held, random).slice(0, count))
      : rankPass(count, held, random);
  }
  return playDecision(position, held, difficulty, random);
}
function playDecision(
  position: HeartsPosition,
  held: readonly Card[],
  difficulty: BotDifficulty,
  random: () => number
) {
  const seat = seatToPlay(position);
  const legal = seat === null ? [] : legalCards(position, seat, held);
  if (legal.length === 0) return null;
  if (difficulty === 'hard')
    return defend(position, held, legal) ?? chooseCard(position, legal, random);
  return difficulty === 'easy'
    ? pick(legal, random)
    : chooseCard(position, legal, random);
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
  difficulties: ['easy', 'medium', 'hard'],
  choose: chooseHeartsDecision,
};

function pressureQueen(
  position: HeartsPosition,
  held: readonly Card[],
  legal: readonly Card[]
) {
  if (
    !position.plays.includes(QUEEN_OF_SPADES) &&
    !held.includes(QUEEN_OF_SPADES)
  ) {
    const low = legal.filter(
      (c) => suitOf(c) === 'S' && rankOf(c) < rankOf(QUEEN_OF_SPADES)
    );
    if (low.length >= 2) return low[0];
  }
  return undefined;
}
