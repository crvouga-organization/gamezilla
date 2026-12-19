import { type Card, cardPoints } from './hearts-cards';
import type { HeartsPosition, Seat } from './hearts-position';
import {
  currentTrick,
  legalCards,
  trickPoints,
  trickWinner,
} from './hearts-tricks';

export function trickResponses(
  position: HeartsPosition,
  seat: Seat,
  hand: readonly Card[]
) {
  const trick = currentTrick(position);
  if (!trick || trick.cards.length === 4) return [];
  return legalCards(position, seat, hand).map((card) => {
    const cards = [...trick.cards, card];
    return {
      card,
      penalty: cardPoints(card, position.format),
      ahead: trickWinner({ leader: trick.leader, cards }) === seat,
      points: trickPoints(cards, position.format),
      complete: cards.length === 4,
    };
  });
}
